import { type TatumWalletsSdk, type WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx, type SwapRouteUpdate, toPortalEthSignParams, formatRawAmount } from './swapNormalize.js'
import { USDC_BY_CHAIN, usdcDecimals } from './chains.js'
import { withTimeout } from './timeout.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'
import { erc20Allowance, erc20ApproveCalldata, erc20BalanceRaw, waitForReceipt, waitForPredicate, portalSignRpcUrl, simulateTransaction } from './evmRpc.js'
import { ensureGasSponsorship, formatGasSponsorshipHint, GasSponsorshipNotReadyError } from './gasSponsorship.js'
import { tryBridgeRecovery, bridgeRecoveryMessage } from './bridgeRecovery.js'

const MAX_UINT256 = (2n ** 256n - 1n)

const NATIVE_SENTINELS = new Set([
  '0x0000000000000000000000000000000000000000',
  '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
])

function isNativeToken(address: string): boolean {
  return NATIVE_SENTINELS.has(address.toLowerCase())
}

export type MpcSignKind = 'swap' | 'bridge'

export function formatMpcSignError(err: unknown, kind: MpcSignKind = 'swap'): string {
  if (err instanceof GasSponsorshipNotReadyError) return err.message
  const gasHint = formatGasSponsorshipHint(err)
  let base: string
  if (err instanceof WalletsApiError) {
    const detail = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    base = detail ? `${err.message}: ${detail.slice(0, 400)}` : err.message
  } else {
    base = err instanceof Error ? err.message : 'Transaction failed'
  }
  if (base.includes('Insufficient USDC')) return base
  if (
    base.includes('TX_BUILD_FAILED')
    || base.includes('execution reverted')
    || base.includes('would fail on-chain')
  ) {
    if (kind === 'bridge') {
      return 'Bridge route expired or could not be executed — click Bridge again to fetch a fresh route. '
        + 'Your funds stay on the source chain until the bridge succeeds.'
    }
    return 'Couldn\'t complete your order — prices move fast. Tap Retry or try a slightly larger amount. Your cash stays put.'
  }
  if (base.includes('Timed out waiting for transaction confirmation')) {
    if (kind === 'bridge') {
      return 'Confirmation is slow — check your portfolio; the bridge may still complete in a few minutes.'
    }
    return 'Swap confirmation is slow — check your portfolio or BscScan in a minute.'
  }
  return gasHint ? `${gasHint} (${base})` : base
}

async function portalSignAndSend(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  walletAddress: string
  share: string
  tx: NormalizedSwapTx
  apiKey: string
  chain: string
  label: string
  signKind?: MpcSignKind
  receiptTimeoutMs?: number
  /** When false, return as soon as Portal submits — do not block on receipt (bridges). */
  waitForReceipt?: boolean
}): Promise<string> {
  const signingToken = await resolveClientSigningToken(opts.sdk, opts.record)
  const client = opts.sdk.initClient({ token: signingToken })
  const details = await client.getClientDetails()
  if (!details.isAccountAbstracted) {
    throw new Error(
      'This wallet was created before gasless mode was enabled (isAccountAbstracted is false). '
      + 'Create a new account to transact without holding native gas.',
    )
  }

  const txParams = toPortalEthSignParams(opts.tx)

  // AA wallets: eth_call often disagrees with Portal's userOp builder — let Portal validate swaps.
  if (opts.signKind !== 'swap') {
    try {
      await simulateTransaction(opts.chain, opts.apiKey, opts.walletAddress, opts.tx)
    } catch (simErr) {
      const simMsg = simErr instanceof Error ? simErr.message : String(simErr)
      if (simMsg.includes('revert') || simMsg.includes('execution')) {
        const kind = opts.signKind ?? 'swap'
        if (kind === 'bridge') {
          throw new Error(
            'Bridge transaction would fail on-chain (route may have expired or balance is too low). '
            + 'Try again — we refresh the route automatically.',
          )
        }
        throw new Error(
          'This order would not go through — try again or use a different amount.',
        )
      }
      throw simErr
    }
  }

  const result = await withTimeout(120_000, opts.label, () => client.sign({
    body: {
      method: 'eth_sendTransaction',
      params: txParams,
      share: opts.share,
      chainId: opts.walletChain,
      to: txParams.to,
      rpcUrl: portalSignRpcUrl(opts.chain),
      sponsorGas: true,
    },
  }))

  const hash = typeof result.data === 'string' ? result.data : String(result.data ?? '')
  const transactionHash = hash.replace(/^"(.*)"$/, '$1')
  if (!transactionHash || transactionHash === '0x' || transactionHash.length < 10) {
    throw new Error('Portal did not return a transaction hash')
  }
  if (opts.waitForReceipt !== false) {
    await waitForReceipt(opts.chain, opts.apiKey, transactionHash, opts.receiptTimeoutMs ?? 90_000)
  }
  return transactionHash
}

export async function runMpcSignJob(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  tx: NormalizedSwapTx
  walletAddress: string
  share: string
  apiKey: string
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  logPrefix?: string
  signKind?: MpcSignKind
  receiptTimeoutMs?: number
  /** Complete the async job when the tx is submitted, not after receipt (bridge UX). */
  releaseJobOnSubmit?: boolean
  bridgeAmount?: string
  bridgeSymbol?: string
  onSuccess?: (transactionHash: string) => Promise<void>
  onFailure?: () => Promise<void>
  /** Re-fetch route calldata and approval fields before sign (swaps). */
  beforeMainTx?: (intent: 'refresh' | 'alternate') => Promise<SwapRouteUpdate | null | void>
}): Promise<void> {
  const {
    jobId, sdk, record, walletChain, walletAddress, share, apiKey, chain,
  } = opts
  let tx = opts.tx
  let approvalAddress = opts.approvalAddress
  let sellToken = opts.sellToken
  let sellAmountRaw = opts.sellAmountRaw
  const prefix = opts.logPrefix ?? 'mpc'
  const signKind: MpcSignKind = opts.signKind ?? (prefix === 'bridge' ? 'bridge' : 'swap')

  async function applyRouteUpdate(update: SwapRouteUpdate | null | void): Promise<void> {
    if (!update) return
    tx = update.tx
    if (update.approvalAddress !== undefined) approvalAddress = update.approvalAddress
    if (update.sellToken !== undefined) sellToken = update.sellToken
    if (update.sellAmountRaw !== undefined) sellAmountRaw = update.sellAmountRaw
  }

  async function ensureSellBalance(): Promise<void> {
    if (!sellToken || !sellAmountRaw || isNativeToken(sellToken)) return
    const required = BigInt(sellAmountRaw)
    const balance = await erc20BalanceRaw(chain, apiKey, sellToken, walletAddress)
    if (balance < required) {
      const usdc = Object.values(USDC_BY_CHAIN).map(a => a.toLowerCase())
      const decimals = usdc.includes(sellToken.toLowerCase()) ? usdcDecimals(chain) : 18
      const have = formatRawAmount(balance.toString(), decimals)
      const need = formatRawAmount(required.toString(), decimals)
      throw new Error(
        `Insufficient USDC on chain — wallet has ${have} but this swap needs ${need}. `
        + 'Deposit or bridge USDC to BNB Chain first.',
      )
    }
  }

  async function ensureTokenApproval(): Promise<void> {
    if (
      !approvalAddress
      || !sellToken
      || !sellAmountRaw
      || isNativeToken(sellToken)
    ) return

    const required = BigInt(sellAmountRaw)
    const allowance = await erc20Allowance(chain, apiKey, sellToken, walletAddress, approvalAddress)
    if (allowance >= required) return

    console.log(`[${prefix}] job ${jobId.slice(0, 8)} approving token for route…`)
    const approveTx: NormalizedSwapTx = {
      to: sellToken,
      data: erc20ApproveCalldata(approvalAddress, MAX_UINT256),
      value: '0',
      gasLimit: '120000',
      chainId: tx.chainId,
    }
    await portalSignAndSend({
      sdk,
      record,
      walletChain,
      walletAddress,
      share,
      tx: approveTx,
      apiKey,
      chain,
      label: 'Token approval',
      signKind,
      receiptTimeoutMs: opts.receiptTimeoutMs,
      waitForReceipt: !opts.releaseJobOnSubmit,
    })
    if (opts.releaseJobOnSubmit) {
      await waitForPredicate(
        async () => {
          const current = await erc20Allowance(chain, apiKey, sellToken!, walletAddress, approvalAddress!)
          return current >= required
        },
        opts.receiptTimeoutMs ?? 120_000,
        2_000,
        'Approval submitted but allowance not confirmed in time',
      )
    }
  }

  try {
    const t0 = Date.now()
    await ensureGasSponsorship(opts.sdk, opts.chain)

    await applyRouteUpdate(opts.beforeMainTx ? await opts.beforeMainTx('refresh') : null)
    await ensureSellBalance()
    await ensureTokenApproval()

    // Refresh calldata after approval; keep the same route provider (do not switch DEX mid-flight).
    await applyRouteUpdate(opts.beforeMainTx ? await opts.beforeMainTx('refresh') : null)
    await ensureSellBalance()
    await ensureTokenApproval()

    let transactionHash: string
    try {
      transactionHash = await portalSignAndSend({
        sdk,
        record,
        walletChain,
        walletAddress,
        share,
        tx,
        apiKey,
        chain,
        label: 'Transaction signing',
        signKind,
        receiptTimeoutMs: opts.receiptTimeoutMs,
        waitForReceipt: !opts.releaseJobOnSubmit,
      })
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr)
      const retryable = msg.includes('revert')
        || msg.includes('would fail')
        || msg.includes('TX_BUILD_FAILED')
      if (retryable && opts.beforeMainTx) {
        await applyRouteUpdate(await opts.beforeMainTx('alternate'))
        await ensureSellBalance()
        await ensureTokenApproval()
        transactionHash = await portalSignAndSend({
          sdk,
          record,
          walletChain,
          walletAddress,
          share,
          tx,
          apiKey,
          chain,
          label: 'Transaction signing (retry)',
          signKind,
          receiptTimeoutMs: opts.receiptTimeoutMs,
          waitForReceipt: !opts.releaseJobOnSubmit,
        })
      } else {
        throw firstErr
      }
    }

    completeSwapJob(jobId, transactionHash)
    if (opts.onSuccess) {
      try {
        await opts.onSuccess(transactionHash)
      } catch (err) {
        console.warn(`[${prefix}] job ${jobId.slice(0, 8)} onSuccess failed:`, err instanceof Error ? err.message : err)
      }
    }

    if (opts.releaseJobOnSubmit) {
      void waitForReceipt(chain, apiKey, transactionHash, opts.receiptTimeoutMs ?? 180_000).catch(err => {
        console.warn(`[${prefix}] job ${jobId.slice(0, 8)} receipt wait:`, err instanceof Error ? err.message : err)
      })
    }

    console.log(`[${prefix}] job ${jobId.slice(0, 8)} ok ${transactionHash.slice(0, 12)}… in ${Date.now() - t0}ms`)
  } catch (err) {
    if (opts.releaseJobOnSubmit && opts.bridgeAmount && opts.bridgeSymbol) {
      const recovered = await tryBridgeRecovery({
        apiKey,
        walletAddress,
        sourceChain: chain,
        symbol: opts.bridgeSymbol,
        amount: opts.bridgeAmount,
      }).catch(() => null)
      if (recovered) {
        const transactionHash = '0x'
        completeSwapJob(jobId, transactionHash)
        if (opts.onSuccess) {
          try {
            await opts.onSuccess(transactionHash)
          } catch (onErr) {
            console.warn(`[${prefix}] job ${jobId.slice(0, 8)} onSuccess failed:`, onErr instanceof Error ? onErr.message : onErr)
          }
        }
        console.log(`[${prefix}] job ${jobId.slice(0, 8)} recovered (${recovered}): ${bridgeRecoveryMessage(recovered)}`)
        return
      }
    }

    const message = formatMpcSignError(err, signKind)
    if (opts.onFailure) await opts.onFailure()
    failSwapJob(jobId, message)
    console.warn(`[${prefix}] job ${jobId.slice(0, 8)} failed:`, message)
    if (err instanceof WalletsApiError && err.body != null) {
      console.warn(`[${prefix}] portal body:`, err.body)
    }
  }
}
