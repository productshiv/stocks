import { type TatumWalletsSdk, WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { withTimeout } from './timeout.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'
import { solanaLamportsBalance, tatumSolanaRpcUrl } from './solanaRpc.js'
import { collectBuyCommission, type SwapCommission } from './commission.js'

const MIN_SOL_LAMPORTS = 5_000_000n // ~0.005 SOL

export function formatSolanaSignError(err: unknown): string {
  if (err instanceof WalletsApiError) {
    const detail = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    return detail ? `${err.message}: ${detail.slice(0, 300)}` : err.message
  }
  return err instanceof Error ? err.message : 'Transaction failed'
}

async function solanaSignAndSend(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  share: string
  swapTransactionBase64: string
  apiKey: string
  walletAddress: string
  label: string
}): Promise<string> {
  const signingToken = await resolveClientSigningToken(opts.sdk, opts.record)
  const client = opts.sdk.initClient({ token: signingToken })

  const lamports = await solanaLamportsBalance(opts.apiKey, opts.walletAddress)
  if (lamports < MIN_SOL_LAMPORTS) {
    throw new Error(
      'Add a little SOL for network fees (~0.01 SOL) — send SOL to your Solana wallet address, then retry.',
    )
  }

  console.log(
    `[sol-sign] ${opts.label} wallet=${opts.walletAddress.slice(0, 8)}… `
    + `lamports=${lamports} txLen=${opts.swapTransactionBase64.length}`,
  )

  const result = await withTimeout(120_000, opts.label, () => client.sign({
    body: {
      method: 'sol_signTransaction',
      params: [opts.swapTransactionBase64],
      share: opts.share,
      chainId: WalletChain.SOLANA_MAINNET,
      rpcUrl: tatumSolanaRpcUrl(opts.apiKey),
    },
  }))

  const hash = typeof result.data === 'string' ? result.data : String(result.data ?? '')
  const signature = hash.replace(/^"(.*)"$/, '$1')
  if (!signature || signature.length < 20) {
    throw new Error('Portal did not return a Solana transaction signature')
  }
  return signature
}

export async function runSolanaSwapSignInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletAddress: string
  share: string
  apiKey: string
  swapTransactionBase64: string
  refreshQuote?: () => Promise<string>
  commission?: SwapCommission | null
}): Promise<void> {
  const jobShort = opts.jobId.slice(0, 8)
  let tx = opts.swapTransactionBase64

  try {
    console.log(`[sol-swap] job ${jobShort} start wallet=${opts.walletAddress.slice(0, 8)}…`)
    if (opts.refreshQuote) {
      tx = await opts.refreshQuote()
      console.log(`[sol-swap] job ${jobShort} refreshed Jupiter tx (${tx.length} bytes b64)`)
    }
    const signature = await solanaSignAndSend({
      sdk: opts.sdk,
      record: opts.record,
      share: opts.share,
      swapTransactionBase64: tx,
      apiKey: opts.apiKey,
      walletAddress: opts.walletAddress,
      label: 'Solana swap',
    })
    completeSwapJob(opts.jobId, signature)
    console.log(`[sol-swap] job ${jobShort} ok ${signature.slice(0, 16)}…`)

    // Collect the brokerage commission as a follow-on SPL USDC transfer. Solana uses a
    // recent-blockhash model (no sequential nonce), so this can fire right after the swap.
    // Best-effort — a failed fee never affects the completed buy.
    if (opts.commission) {
      await collectBuyCommission({
        sdk: opts.sdk,
        record: opts.record,
        walletChain: WalletChain.SOLANA_MAINNET,
        chain: 'solana-mainnet',
        share: opts.share,
        apiKey: opts.apiKey,
        walletAddress: opts.walletAddress,
        jobId: opts.jobId,
        commission: opts.commission,
      })
    }
  } catch (err) {
    const message = formatSolanaSignError(err)
    failSwapJob(opts.jobId, message)
    console.warn(`[sol-swap] job ${jobShort} failed:`, message)
    if (err instanceof WalletsApiError && err.body != null) {
      console.warn(`[sol-swap] job ${jobShort} portal:`, err.body)
    }
  }
}
