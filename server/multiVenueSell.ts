import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { alternateVenuesForContract, type StockVenue } from './venues.js'
import { erc20BalanceRaw, rawToHuman } from './evmRpc.js'
import {
  resolveSwapExecuteQuote,
  fetchBestVenueSwapQuoteWithDeadline,
  getXStockSharePrice,
} from './swap.js'
import { getXStockTokenUnitPriceUsd } from './xstockPortfolio.js'
import { runSwapSignInBackground } from './swapExecute.js'
import { completeSwapJob, failSwapJob, createSwapJob, linkSwapJobActivity } from './swapJobs.js'
import { recordActivity } from './activity.js'

const DUST_SHARES = 1e-8

export interface SellLeg {
  tokenContract: string
  amount: string
  venue: 'xstock' | 'ondo'
  /** Share-equivalent balance on this venue (UI units). */
  humanBalance: number
}

interface HeldVenue {
  venue: StockVenue
  /** Sellable size in share units (what the quote/execute APIs expect). */
  shareBalance: number
  /** Exact string for quoting this venue's full balance. */
  fullAmount: string
}

/**
 * On-chain balance → share units for planning.
 * xStock: token units converted via unit price / stock price.
 * Ondo: token units are 1:1 with shares.
 */
async function heldVenuesForContract(opts: {
  chain: string
  tokenContract: string
  walletAddress: string
  apiKey: string
  tatumGet: (path: string) => Promise<unknown>
}): Promise<HeldVenue[]> {
  const venues = alternateVenuesForContract(opts.tokenContract, opts.chain)
  const held: HeldVenue[] = []

  for (const v of venues) {
    try {
      const raw = await erc20BalanceRaw(opts.chain, opts.apiKey, v.contract, opts.walletAddress)
      if (raw <= 0n) continue
      const tokenHuman = rawToHuman(raw, v.decimals)
      if (tokenHuman <= DUST_SHARES) continue

      let shareBalance = tokenHuman
      if (v.venue === 'xstock') {
        const [stockPrice, unitPrice] = await Promise.all([
          getXStockSharePrice(opts.tatumGet, opts.chain, v.contract),
          getXStockTokenUnitPriceUsd(v.contract),
        ])
        if (!stockPrice || !unitPrice || stockPrice <= 0 || unitPrice <= 0) continue
        shareBalance = tokenHuman * unitPrice / stockPrice
      }

      if (shareBalance <= DUST_SHARES) continue
      held.push({
        venue: v,
        shareBalance,
        fullAmount: formatShareAmount(shareBalance),
      })
    } catch {
      // skip venue
    }
  }

  held.sort((a, b) => b.shareBalance - a.shareBalance)
  return held
}

/**
 * Split a sell across held venues when the requested share amount exceeds any single
 * venue balance (e.g. Max with both NVDAx + NVDAon). Returns one leg when a single
 * venue covers the amount. Amounts are always in share units.
 */
export async function planSellLegs(opts: {
  chain: string
  tokenContract: string
  amount: string
  walletAddress: string
  apiKey: string
  tatumGet: (path: string) => Promise<unknown>
}): Promise<SellLeg[]> {
  const requested = parseFloat(opts.amount)
  if (!Number.isFinite(requested) || requested <= 0) return []

  const held = await heldVenuesForContract(opts)
  if (held.length === 0) return []

  if (held.length === 1) {
    const h = held[0]
    const take = Math.min(requested, h.shareBalance)
    if (take <= DUST_SHARES) return []
    return [{
      tokenContract: h.venue.contract,
      amount: formatShareAmount(take),
      venue: h.venue.venue,
      humanBalance: h.shareBalance,
    }]
  }

  let remaining = requested
  const legs: SellLeg[] = []
  for (const h of held) {
    if (remaining <= DUST_SHARES) break
    const take = Math.min(remaining, h.shareBalance)
    if (take <= DUST_SHARES) continue
    // Leave a tiny buffer so float→raw never exceeds on-chain balance.
    const capped = Math.min(take, h.shareBalance * (1 - 1e-9))
    legs.push({
      tokenContract: h.venue.contract,
      amount: formatShareAmount(capped),
      venue: h.venue.venue,
      humanBalance: h.shareBalance,
    })
    remaining -= take
  }

  return legs
}

/**
 * Probe each held venue for a real market quote and return the largest amount that
 * can actually be sold (sum of venues that quote successfully).
 */
export async function computeMaxSellable(opts: {
  chain: string
  tokenContract: string
  walletAddress: string
  apiKey: string
  tatumGet: (path: string) => Promise<unknown>
}): Promise<{
  amount: string
  multiVenue: boolean
  legs: number
  venues: Array<{ venue: 'xstock' | 'ondo'; amount: string }>
}> {
  const held = await heldVenuesForContract(opts)
  if (held.length === 0) {
    return { amount: '0', multiVenue: false, legs: 0, venues: [] }
  }

  const sellable: Array<{ venue: 'xstock' | 'ondo'; amount: string; shares: number }> = []

  await Promise.all(held.map(async h => {
    // Slightly under full balance to avoid insufficient-balance rejects from float noise.
    const amount = formatShareAmount(h.shareBalance * (1 - 1e-9))
    if (parseFloat(amount) <= DUST_SHARES) return
    try {
      const quote = await fetchBestVenueSwapQuoteWithDeadline(opts.tatumGet, {
        side: 'sell',
        chain: opts.chain,
        tokenContract: h.venue.contract,
        amount,
        walletAddress: opts.walletAddress,
      }, [h.venue.contract])
      if (quote?.transactionRequest || quote?.executionModel === 'pcsx-dutch') {
        sellable.push({
          venue: h.venue.venue,
          amount,
          shares: parseFloat(amount),
        })
      }
    } catch {
      // Venue not swappable at this size — skip for Max.
    }
  }))

  if (sellable.length === 0) {
    return { amount: '0', multiVenue: false, legs: 0, venues: [] }
  }

  const total = sellable.reduce((s, v) => s + v.shares, 0)
  return {
    amount: formatShareAmount(total),
    multiVenue: sellable.length > 1,
    legs: sellable.length,
    venues: sellable.map(v => ({ venue: v.venue, amount: v.amount })),
  }
}

function formatShareAmount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  // Enough precision for share dust without scientific notation.
  return n.toFixed(12).replace(/\.?0+$/, '') || '0'
}

/**
 * Run each sell leg as its own signed swap, waiting for receipt between legs so the
 * AA nonce advances. Parent job completes with the last tx hash.
 */
export async function runMultiVenueSellInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  walletAddress: string
  share: string
  apiKey: string
  legs: SellLeg[]
  symbol: string | null
  tatumGet: (path: string) => Promise<unknown>
}): Promise<void> {
  const hashes: string[] = []
  try {
    for (let i = 0; i < opts.legs.length; i++) {
      const leg = opts.legs[i]
      const isLast = i === opts.legs.length - 1

      const activityId = await recordActivity({
        walletAddress: opts.walletAddress,
        chain: opts.chain,
        type: 'sell',
        status: 'pending',
        symbol: opts.symbol,
        tokenContract: leg.tokenContract,
        amount: leg.amount,
        meta: {
          multiVenue: true,
          venue: leg.venue,
          leg: i + 1,
          legs: opts.legs.length,
          parentJobId: opts.jobId,
        },
      })

      const legJobId = isLast ? opts.jobId : createSwapJob(activityId).id
      if (isLast) linkSwapJobActivity(opts.jobId, activityId)

      const fresh = await resolveSwapExecuteQuote(opts.tatumGet, {
        side: 'sell',
        chain: opts.chain,
        tokenContract: leg.tokenContract,
        amount: leg.amount,
        walletAddress: opts.walletAddress,
      })
      if (!fresh.transactionRequest && fresh.executionModel !== 'pcsx-dutch') {
        throw new Error(`No market for sell leg ${i + 1} (${leg.venue}) — try again.`)
      }

      console.log(
        `[swap] multi-venue sell job ${opts.jobId.slice(0, 8)} leg ${i + 1}/${opts.legs.length} `
        + `${leg.venue} ${leg.amount}`,
      )

      await runSwapSignInBackground({
        jobId: legJobId,
        sdk: opts.sdk,
        record: opts.record,
        walletChain: opts.walletChain,
        chain: opts.chain,
        tx: fresh.transactionRequest ?? {
          to: '0x0000000000000000000000000000000000000000',
          data: '0x',
          value: '0',
        },
        walletAddress: opts.walletAddress,
        share: opts.share,
        apiKey: opts.apiKey,
        approvalAddress: fresh.approvalAddress,
        sellToken: fresh.sellToken,
        sellAmountRaw: fresh.sellAmountRaw,
        quoteProvider: fresh.provider,
        quoteRefresh: {
          side: 'sell',
          chain: opts.chain,
          tokenContract: leg.tokenContract,
          amount: leg.amount,
          walletAddress: opts.walletAddress,
        },
        awaitReceipt: true,
        tatumGet: opts.tatumGet,
      })

      const { getSwapJob } = await import('./swapJobs.js')
      const done = getSwapJob(legJobId)
      if (done?.status === 'failed') {
        throw new Error(done.error ?? `Sell leg ${i + 1} failed`)
      }
      if (done?.transactionHash) hashes.push(done.transactionHash)
    }

    // Parent may already be completed by the last leg's runSwapSignInBackground.
    const parent = (await import('./swapJobs.js')).getSwapJob(opts.jobId)
    if (parent && parent.status === 'pending') {
      completeSwapJob(opts.jobId, hashes[hashes.length - 1] ?? '0x')
    }
    console.log(
      `[swap] multi-venue sell job ${opts.jobId.slice(0, 8)} ok `
      + `${opts.legs.length} legs: ${hashes.map(h => h.slice(0, 10)).join(', ')}`,
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.warn(`[swap] multi-venue sell job ${opts.jobId.slice(0, 8)} failed:`, message)
    failSwapJob(opts.jobId, message)
  }
}
