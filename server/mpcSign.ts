import { type TatumWalletsSdk, type WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx, type SwapRouteUpdate, toPortalEthSignParams, formatRawAmount } from './swapNormalize.js'
import { USDC_BY_CHAIN, usdcDecimals, explorerName, chainById } from './chains.js'
import { withTimeout } from './timeout.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'
import { recordCommissionEvent, type SwapCommission } from './commission.js'
import { erc20Allowance, erc20ApproveCalldata, erc20BalanceRaw, waitForReceipt, waitForPredicate, portalSignRpcUrl, simulateTransaction } from './evmRpc.js'
import { ensureGasSponsorship, formatGasSponsorshipHint, GasSponsorshipNotReadyError, chainUsesSponsorGas } from './gasSponsorship.js'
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

function portalErrorBody(err: unknown): { id?: string; message?: string; code?: number } | null {
  if (!(err instanceof WalletsApiError) || err.body == null) return null
  if (typeof err.body === 'object' && err.body !== null && !Array.isArray(err.body)) {
    return err.body as { id?: string; message?: string; code?: number }
  }
  if (typeof err.body === 'string') {
    try {
      return JSON.parse(err.body) as { id?: string; message?: string; code?: number }
    } catch {
      return { message: err.body }
    }
  }
  return null
}

function maskRpcUrl(url: string): string {
  return url.replace(/\/[a-f0-9-]{20,}$/i, '/***')
}

export function formatMpcSignError(err: unknown, kind: MpcSignKind = 'swap', chain?: string): string {
  if (err instanceof GasSponsorshipNotReadyError) return err.message
  const gasHint = formatGasSponsorshipHint(err)
  const portal = portalErrorBody(err)

  let base: string
  if (err instanceof WalletsApiError) {
    const detail = portal?.message
      ?? (err.body != null
        ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
        : '')
    base = detail ? `${err.message}: ${detail.slice(0, 400)}` : err.message
  } else {
    base = err instanceof Error ? err.message : 'Transaction failed'
  }

  if (base.includes('Insufficient USDC') || base.includes('Insufficient balance to sell')) return base

  if (
    portal?.id === 'TX_BUILD_FAILED'
    || base.includes('Alchemy URL not found')
    || base.includes('Failed to create user operation')
  ) {
    const detail = portal?.message ?? base
    if (detail.includes('Alchemy URL not found')) {
      return 'Could not send your order on BNB Chain — wallet relay could not reach the network. Retry in a moment.'
    }
    return `Could not send your order: ${detail.slice(0, 220)}`
  }

  if (
    base.includes('execution reverted')
    || base.includes('would fail on-chain')
  ) {
    if (kind === 'bridge') {
      return 'Bridge route expired or could not be executed — click Bridge again to fetch a fresh route. '
        + 'Your funds stay on the source chain until the bridge succeeds.'
    }
    return 'Couldn\'t complete your order — the trade may have moved. Tap Retry or try a slightly larger amount. Your cash stays put.'
  }
  if (base.includes('Timed out waiting for transaction confirmation')) {
    const scan = chain ? explorerName(chain) : 'the block explorer'
    if (kind === 'bridge') {
      return 'Confirmation is slow — check your portfolio; the bridge may still complete in a few minutes.'
    }
    return `Swap submitted — confirmation is slow. Check ${scan} in a minute; your order may still land.`
  }
  return gasHint ? `${gasHint} (${base})` : base
}

function portalErrorText(err: unknown): string {
  if (err instanceof WalletsApiError) {
    const body = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    return body ? `${err.message}: ${body}` : err.message
  }
  return err instanceof Error ? err.message : String(err)
}

export async function portalSignAndSend(opts: {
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
      'This wallet was created before gasless mode (isAccountAbstracted is false). '
      + 'Upgrade your wallet in Settings to use account abstraction.',
    )
  }

  const txParams = toPortalEthSignParams(opts.tx)
  const rpcUrl = portalSignRpcUrl(opts.chain, opts.apiKey)
  const sponsorGas = chainUsesSponsorGas(opts.chain)

  console.log(
    `[sign] ${opts.label} chain=${opts.chain} caip=${opts.walletChain} `
    + `rpc=${maskRpcUrl(rpcUrl)} to=${txParams.to} dataBytes=${txParams.data.length} sponsorGas=${sponsorGas} aa=true`,
  )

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
      rpcUrl,
      sponsorGas,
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
  /** Commission collected inside the swap tx (0x swapFee) — recorded on complete. */
  embeddedCommission?: SwapCommission | null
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
  const jobShort = jobId.slice(0, 8)

  function logStep(step: string, extra?: Record<string, unknown>): void {
    if (extra) console.log(`[${prefix}] job ${jobShort} ${step}`, extra)
    else console.log(`[${prefix}] job ${jobShort} ${step}`)
  }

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
      const isUsdc = usdc.includes(sellToken.toLowerCase())
      const decimals = isUsdc ? usdcDecimals(chain) : 18
      const have = formatRawAmount(balance.toString(), decimals)
      const need = formatRawAmount(required.toString(), decimals)
      const label = chainById(chain)?.label ?? chain.replace('-mainnet', '')
      // USDC insufficient ⇒ a buy needs more funds; otherwise the token being sold ran short.
      throw new Error(
        isUsdc
          ? `Insufficient USDC on ${label} — wallet has ${have} but this order needs ${need}. `
            + `Deposit or bridge USDC to ${label} first.`
          : `Insufficient balance to sell — wallet has ${have} but this order needs ${need}. `
            + 'Get a fresh quote or lower the amount.',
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

    console.log(`[${prefix}] job ${jobShort} approving ${sellToken?.slice(0, 10)}… for spender ${approvalAddress?.slice(0, 10)}…`)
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
    logStep('start', {
      chain,
      wallet: walletAddress.slice(0, 10),
      to: tx.to,
      sellToken: sellToken?.slice(0, 10) ?? null,
      sellAmountRaw: sellAmountRaw ?? null,
      approvalAddress: approvalAddress?.slice(0, 10) ?? null,
    })

    await ensureGasSponsorship(opts.sdk, opts.chain)
    logStep('gas sponsorship ok')

    await applyRouteUpdate(opts.beforeMainTx ? await opts.beforeMainTx('refresh') : null)
    logStep('route refresh (pre-approval)', { to: tx.to, approvalAddress: approvalAddress?.slice(0, 10) ?? null })
    await ensureSellBalance()
    await ensureTokenApproval()

    // Refresh calldata after approval; keep the same route provider (do not switch DEX mid-flight).
    await applyRouteUpdate(opts.beforeMainTx ? await opts.beforeMainTx('refresh') : null)
    logStep('route refresh (post-approval)', { to: tx.to, approvalAddress: approvalAddress?.slice(0, 10) ?? null })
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
      const portal = portalErrorBody(firstErr)
      logStep('sign failed (first attempt)', {
        message: portal?.message ?? msg,
        portalId: portal?.id ?? null,
        portalCode: portal?.code ?? null,
      })
      const retryable = msg.includes('revert')
        || msg.includes('would fail')
        || msg.includes('TX_BUILD_FAILED')
        || msg.includes('Alchemy URL not found')
      if (retryable && opts.beforeMainTx) {
        logStep('retrying with alternate route')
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

    if (opts.embeddedCommission) {
      recordCommissionEvent({
        walletAddress,
        chain,
        commission: opts.embeddedCommission,
        txHash: transactionHash,
        status: 'confirmed',
        bundled: true,
      })
    }

    const fireOnSuccess = async () => {
      if (!opts.onSuccess) return
      try {
        await opts.onSuccess(transactionHash)
      } catch (err) {
        console.warn(`[${prefix}] job ${jobId.slice(0, 8)} onSuccess failed:`, err instanceof Error ? err.message : err)
      }
    }

    if (opts.releaseJobOnSubmit) {
      // The tx was only submitted (not mined). Defer follow-on actions (e.g. brokerage
      // commission, another AA userOp from the same wallet) until the receipt confirms —
      // otherwise the second userOp collides on the account nonce and the bundler rejects
      // it, silently dropping the commission while the buy still succeeds.
      void waitForReceipt(chain, apiKey, transactionHash, opts.receiptTimeoutMs ?? 180_000)
        .catch(err => {
          console.warn(`[${prefix}] job ${jobId.slice(0, 8)} receipt wait:`, err instanceof Error ? err.message : err)
        })
        .finally(() => { void fireOnSuccess() })
    } else {
      await fireOnSuccess()
    }

    console.log(`[${prefix}] job ${jobShort} ok ${transactionHash.slice(0, 12)}… in ${Date.now() - t0}ms`)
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

    const message = formatMpcSignError(err, signKind, chain)
    if (opts.onFailure) await opts.onFailure()
    failSwapJob(jobId, message)
    const portal = portalErrorBody(err)
    console.warn(`[${prefix}] job ${jobShort} failed:`, message)
    if (portal) {
      console.warn(`[${prefix}] job ${jobShort} portal:`, JSON.stringify(portal))
    } else if (err instanceof WalletsApiError && err.body != null) {
      console.warn(`[${prefix}] job ${jobShort} portal body:`, err.body)
    }
  }
}
