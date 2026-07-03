import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { ensureGasSponsorship } from './gasSponsorship.js'
import { withTimeout } from './timeout.js'
import { tatumRpcUrl } from './evmRpc.js'
import { USDC_BY_CHAIN, usdcDecimals } from './chains.js'
import { toRawAmount, formatRawAmount } from './swapNormalize.js'
import { getCommissionBps, getCommissionWallet } from './appSettings.js'

const SOLANA_MAINNET = 'solana-mainnet'

export interface BuyCommission {
  /** Net USDC to actually swap (human string) — entered amount minus commission. */
  netAmount: string
  /** Commission USDC to collect (human string). */
  commissionAmount: string
  /** Commission-receiving wallet. */
  wallet: string
}

/**
 * Compute the inclusive brokerage commission for a buy (USDC → token). "Inclusive" means
 * `netAmount + commissionAmount === entered amount`, so the total USDC leaving the user's
 * wallet equals what they typed. Returns null when commission is disabled, unconfigured,
 * or not applicable (non-EVM chain / amount too small to yield a positive commission).
 */
export function computeBuyCommission(chain: string, amountHuman: string): BuyCommission | null {
  if (chain === SOLANA_MAINNET) return null // EVM-only for now
  const bps = getCommissionBps()
  const wallet = getCommissionWallet()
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

/**
 * Transfer the collected commission (USDC, human amount) to the commission wallet via the
 * same gasless AA `sendAssets` path used by withdrawals. Best-effort — callers should not
 * fail the user's trade if this throws (the swap has already gone through).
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

  await ensureGasSponsorship(opts.sdk, opts.chain)
  const signingToken = await resolveClientSigningToken(opts.sdk, opts.record)
  const client = opts.sdk.initClient({ token: signingToken })

  const result = await withTimeout(90_000, 'Commission', () => client.sendAssets({
    body: {
      share: opts.share,
      chain: opts.walletChain,
      to: opts.toAddress,
      token: usdc,
      amount: opts.usdcAmount,
      rpcUrl: tatumRpcUrl(opts.chain, opts.apiKey),
      sponsorGas: true,
    },
  }))
  const hash = result.transactionHash
  if (!hash) throw new Error('Commission transfer did not return a transaction hash')
  return hash
}
