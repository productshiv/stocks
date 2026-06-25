import { type TatumWalletsSdk, type WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx, toPortalEthSignParams } from './swapNormalize.js'
import { withTimeout } from './timeout.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'
import { erc20Allowance, erc20ApproveCalldata, waitForReceipt, portalSignRpcUrl } from './evmRpc.js'
import { ensureGasSponsorship, formatGasSponsorshipHint, GasSponsorshipNotReadyError } from './gasSponsorship.js'

const MAX_UINT256 = (2n ** 256n - 1n)

function formatPortalError(err: unknown): string {
  if (err instanceof GasSponsorshipNotReadyError) return err.message
  const gasHint = formatGasSponsorshipHint(err)
  if (err instanceof WalletsApiError) {
    const detail = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    const base = detail ? `${err.message}: ${detail.slice(0, 400)}` : err.message
    return gasHint ? `${gasHint} (${base})` : base
  }
  const base = err instanceof Error ? err.message : 'Swap execution failed'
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
}): Promise<string> {
  const signingToken = await resolveClientSigningToken(opts.sdk, opts.record)
  const client = opts.sdk.initClient({ token: signingToken })
  const details = await client.getClientDetails()
  if (!details.isAccountAbstracted) {
    throw new Error(
      'This wallet was created before gasless mode was enabled (isAccountAbstracted is false). '
      + 'Create a new account to swap without holding BNB for gas.',
    )
  }

  const txParams = toPortalEthSignParams(opts.tx)

  const result = await withTimeout(120_000, opts.label, () => client.sign({
    body: {
      method: 'eth_sendTransaction',
      // Portal Enclave expects the tx object directly — not JSON-RPC params: [tx]
      params: txParams,
      share: opts.share,
      chainId: opts.walletChain,
      to: txParams.to,
      // Bare gateway URL — API key in path forces direct RPC broadcast and bypasses gas relayer.
      rpcUrl: portalSignRpcUrl(opts.chain),
      sponsorGas: true,
    },
  }))

  const hash = typeof result.data === 'string' ? result.data : String(result.data ?? '')
  const transactionHash = hash.replace(/^"(.*)"$/, '$1')
  await waitForReceipt(opts.chain, opts.apiKey, transactionHash)
  return transactionHash
}

export async function runSwapSignInBackground(opts: {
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
}): Promise<void> {
  const { jobId, sdk, record, walletChain, tx, walletAddress, share, apiKey, chain } = opts
  try {
    const t0 = Date.now()
    await ensureGasSponsorship(opts.sdk, opts.chain)

    if (opts.approvalAddress && opts.sellToken && opts.sellAmountRaw) {
      const required = BigInt(opts.sellAmountRaw)
      const allowance = await erc20Allowance(chain, apiKey, opts.sellToken, walletAddress, opts.approvalAddress)
      if (allowance < required) {
        console.log(`[swap] job ${jobId.slice(0, 8)} approving USDC for Li.Fi…`)
        const approveTx: NormalizedSwapTx = {
          to: opts.sellToken,
          data: erc20ApproveCalldata(opts.approvalAddress, MAX_UINT256),
          value: '0',
          gasLimit: '120000',
          chainId: tx.chainId ?? 8453,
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
          label: 'USDC approval',
        })
      }
    }

    const transactionHash = await portalSignAndSend({
      sdk,
      record,
      walletChain,
      walletAddress,
      share,
      tx,
      apiKey,
      chain,
      label: 'Swap signing',
    })

    completeSwapJob(jobId, transactionHash)
    console.log(`[swap] job ${jobId.slice(0, 8)} ok ${transactionHash.slice(0, 12)}… in ${Date.now() - t0}ms`)
  } catch (err) {
    const message = formatPortalError(err)
    failSwapJob(jobId, message)
    console.warn(`[swap] job ${jobId.slice(0, 8)} failed:`, message)
    if (err instanceof WalletsApiError && err.body != null) {
      console.warn(`[swap] portal body:`, err.body)
    }
  }
}
