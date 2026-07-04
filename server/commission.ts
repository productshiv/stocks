import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { ensureGasSponsorship } from './gasSponsorship.js'
import { withTimeout } from './timeout.js'
import { tatumRpcUrl } from './evmRpc.js'
import { tatumSolanaRpcUrl } from './solanaRpc.js'
import { USDC_BY_CHAIN, usdcDecimals } from './chains.js'
import { toRawAmount, formatRawAmount } from './swapNormalize.js'
import { getCommissionBps, getCommissionWalletForChain } from './appSettings.js'
import { recordActivity } from './activity.js'

const SOLANA_MAINNET = 'solana-mainnet'

export interface BuyCommission {
  /** Net USDC to actually swap (human string) — entered amount minus commission. */
  netAmount: string
  /** Commission USDC to collect (human string). */
  commissionAmount: string
  /** Commission-receiving wallet (chain-appropriate: EVM addr or Solana addr). */
  wallet: string
}

/** Brokerage commission to collect after a buy settles (USDC transfer to the house wallet). */
export interface SwapCommission {
  toAddress: string
  /** USDC amount to transfer (human string). */
  usdcAmount: string
  /** Ticker of the asset the commission was charged on (for the activity ledger). */
  symbol?: string | null
}

/**
 * Compute the inclusive brokerage commission for a buy (USDC → token). "Inclusive" means
 * `netAmount + commissionAmount === entered amount`, so the total USDC leaving the user's
 * wallet equals what they typed. Works on every chain that has a USDC address and a
 * configured commission wallet (EVM chains + Solana). Returns null when commission is
 * disabled, unconfigured, or the amount is too small to yield a positive commission.
 */
export function computeBuyCommission(chain: string, amountHuman: string): BuyCommission | null {
  const bps = getCommissionBps()
  const wallet = getCommissionWalletForChain(chain)
  if (bps <= 0 || !wallet) return null
  if (!USDC_BY_CHAIN[chain]) return null

  const decimals = usdcDecimals(chain)
  let amountRaw: bigint
  try {
    amountRaw = BigInt(toRawAmount(amountHuman, decimals))
  } catch {
    return null
  }
  if (amountRaw <= 0n) return null

  const commissionRaw = (amountRaw * BigInt(bps)) / 10_000n
  const netRaw = amountRaw - commissionRaw
  if (commissionRaw <= 0n || netRaw <= 0n) return null

  return {
    netAmount: formatRawAmount(netRaw.toString(), decimals),
    commissionAmount: formatRawAmount(commissionRaw.toString(), decimals),
    wallet,
  }
}

/** Params for providers that embed commission in the swap tx (0x swapFee). */
export function buildBuyCommissionGross(chain: string, grossAmount: string): {
  wallet: string
  bps: number
  grossAmount: string
} | null {
  const commission = computeBuyCommission(chain, grossAmount)
  if (!commission) return null
  return {
    wallet: commission.wallet,
    bps: getCommissionBps(),
    grossAmount,
  }
}

/**
 * Transfer the collected commission (USDC, human amount) to the commission wallet via the
 * SDK's chain-agnostic `sendAssets` (build + sign + broadcast). EVM uses gas sponsorship;
 * Solana pays fees from the wallet's SOL. Best-effort — callers should not fail the user's
 * trade if this throws (the swap has already gone through).
 */
export async function sendBuyCommission(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  toAddress: string
  usdcAmount: string
}): Promise<string> {
  const usdc = USDC_BY_CHAIN[opts.chain]
  if (!usdc) throw new Error(`No USDC configured for ${opts.chain}`)

  const isSolana = opts.chain === SOLANA_MAINNET
  if (!isSolana) await ensureGasSponsorship(opts.sdk, opts.chain)

  const signingToken = await resolveClientSigningToken(opts.sdk, opts.record)
  const client = opts.sdk.initClient({ token: signingToken })

  const result = await withTimeout(90_000, 'Commission', () => client.sendAssets({
    body: {
      share: opts.share,
      chain: opts.walletChain,
      to: opts.toAddress,
      token: usdc,
      amount: opts.usdcAmount,
      rpcUrl: isSolana ? tatumSolanaRpcUrl(opts.apiKey) : tatumRpcUrl(opts.chain, opts.apiKey),
      ...(isSolana ? {} : { sponsorGas: true }),
    },
  }))
  const hash = result.transactionHash
  if (!hash) throw new Error('Commission transfer did not return a transaction hash')
  return hash
}

/**
 * Record a commission event in the activity ledger (confirmed or failed).
 */
export function recordCommissionEvent(opts: {
  walletAddress: string
  chain: string
  commission: SwapCommission
  txHash?: string | null
  status: 'confirmed' | 'failed'
  error?: string
  bundled?: boolean
}): void {
  void recordActivity({
    walletAddress: opts.walletAddress,
    chain: opts.chain,
    type: 'commission',
    status: opts.status,
    symbol: opts.commission.symbol ?? 'USDC',
    amount: opts.commission.usdcAmount,
    usdValue: opts.commission.usdcAmount,
    txHash: opts.txHash ?? null,
    meta: {
      recipient: opts.commission.toAddress,
      ...(opts.bundled ? { bundled: true } : {}),
      ...(opts.error ? { error: opts.error } : {}),
    },
  })
}

/**
 * Collect a brokerage commission after a buy settles and record the outcome in the activity
 * ledger. Never throws — a failed fee collection must not affect the user's completed trade,
 * but it IS recorded as a `failed` commission event so it's visible in the admin Activity tab
 * instead of vanishing silently.
 */
export async function collectBuyCommission(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  walletAddress: string
  jobId: string
  commission: SwapCommission
}): Promise<void> {
  const { commission } = opts
  const jobShort = opts.jobId.slice(0, 8)
  try {
    const hash = await sendBuyCommission({
      sdk: opts.sdk,
      record: opts.record,
      walletChain: opts.walletChain,
      chain: opts.chain,
      share: opts.share,
      apiKey: opts.apiKey,
      toAddress: commission.toAddress,
      usdcAmount: commission.usdcAmount,
    })
    console.log(`[swap] job ${jobShort} commission ${commission.usdcAmount} USDC → ${commission.toAddress.slice(0, 10)}… ${hash.slice(0, 12)}…`)
    recordCommissionEvent({
      walletAddress: opts.walletAddress,
      chain: opts.chain,
      commission,
      txHash: hash,
      status: 'confirmed',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.warn(`[swap] job ${jobShort} commission transfer failed:`, message)
    recordCommissionEvent({
      walletAddress: opts.walletAddress,
      chain: opts.chain,
      commission,
      status: 'failed',
      error: message,
    })
  }
}
