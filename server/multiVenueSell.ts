import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { alternateVenuesForContract, type StockVenue } from './venues.js'
import { erc20BalanceRaw, rawToHuman } from './evmRpc.js'
import {
  resolveSwapExecuteQuote,
  fetchBestVenueSwapQuoteWithDeadline,
} from './swap.js'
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
 * On-chain / portfolio balance → share units for planning.
 *
 * Portfolio displays both Ondo and xStock token balances as "shares" (1 token ≈ 1 share
 * for Ondo; xStock enrich path uses the same convention). Max MUST use that same unit —
 * converting via DexScreener unit price used to silently drop venues when the price API
 * failed, which produced "No balance found" while Portfolio still showed holdings.
 */
async function heldVenuesForContract(opts: {
  chain: string
  tokenContract: string
  walletAddress: string
  apiKey: string
  tatumGet: (path: string) => Promise<unknown>
}): Promise<HeldVenue[]> {
  const venues = alternateVenuesForContract(opts.tokenContract, opts.chain)
  if (venues.length === 0) {
    console.warn(
      `[swap] heldVenues: no venues registered for ${opts.tokenContract.slice(0, 10)}… on ${opts.chain}`,
    )
    return []
  }

  // Same source as /api/portfolio — Tatum can surface balances when a direct eth_call flaps.
  const portfolioBal = new Map<string, number>()
  try {
    const { fetchTatumWalletPortfolio } = await import('./portfolioBalances.js')
    const items = await fetchTatumWalletPortfolio(opts.tatumGet, opts.chain, opts.walletAddress)
    for (const item of items) {
      const addr = item.tokenAddress ? String(item.tokenAddress).toLowerCase() : ''
      if (!addr) continue
      const bal = parseFloat(String(item.balance ?? '0'))
      if (Number.isFinite(bal) && bal > DUST_SHARES) portfolioBal.set(addr, bal)
    }
  } catch (err) {
    console.warn('[swap] heldVenues: portfolio lookup failed:', err instanceof Error ? err.message : err)
  }

  const held: HeldVenue[] = []
  for (const v of venues) {
    const key = v.contract.toLowerCase()
    let tokenHuman = portfolioBal.get(key) ?? 0
    let source: 'rpc' | 'portfolio' | 'none' = tokenHuman > 0 ? 'portfolio' : 'none'

    try {
      const raw = await erc20BalanceRaw(opts.chain, opts.apiKey, v.contract, opts.walletAddress)
      const onChain = rawToHuman(raw, v.decimals)
      if (onChain > DUST_SHARES) {
        tokenHuman = onChain
        source = 'rpc'
      } else if (tokenHuman > DUST_SHARES) {
        console.warn(
          `[swap] heldVenues: ${v.venue} rpc=0 portfolio=${tokenHuman} — using portfolio balance`,
        )
      }
    } catch (err) {
      console.warn(
        `[swap] heldVenues: ${v.venue} rpc failed:`,
        err instanceof Error ? err.message : err,
      )
    }

    if (tokenHuman <= DUST_SHARES) {
      console.log(`[swap] heldVenues: ${v.venue} empty (source=${source})`)
      continue
    }

    // Match portfolio share units — never drop a real balance because a unit-price API failed.
    held.push({
      venue: v,
      shareBalance: tokenHuman,
      fullAmount: formatShareAmount(tokenHuman),
    })
  }

  held.sort((a, b) => b.shareBalance - a.shareBalance)
  console.log(
    `[swap] heldVenues: ${opts.walletAddress.slice(0, 10)}… `
    + (held.length
      ? held.map(h => `${h.venue.venue}=${h.fullAmount}`).join(' ')
      : 'none'),
  )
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
 * can actually be sold (sum of venues that quote successfully), plus a per-venue
 * breakdown so the UI can explain held vs swappable.
 */
export async function computeMaxSellable(opts: {
  chain: string
  tokenContract: string
  walletAddress: string
  apiKey: string
  tatumGet: (path: string) => Promise<unknown>
}): Promise<{
  amount: string
  heldAmount: string
  multiVenue: boolean
  legs: number
  message: string | null
  venues: Array<{
    venue: 'xstock' | 'ondo'
    label: string
    heldAmount: string
    sellableAmount: string
    status: 'ok' | 'too_small' | 'no_liquidity' | 'error'
    detail: string | null
  }>
}> {
  const held = await heldVenuesForContract(opts)
  if (held.length === 0) {
    return {
      amount: '0',
      heldAmount: '0',
      multiVenue: false,
      legs: 0,
      message: 'No balance found for this stock on either venue.',
      venues: [],
    }
  }

  const heldTotal = held.reduce((s, h) => s + h.shareBalance, 0)
  const venueRows: Array<{
    venue: 'xstock' | 'ondo'
    label: string
    heldAmount: string
    sellableAmount: string
    status: 'ok' | 'too_small' | 'no_liquidity' | 'error'
    detail: string | null
    shares: number
  }> = []

  await Promise.all(held.map(async h => {
    const label = h.venue.venue === 'ondo' ? 'Ondo' : 'xStock'
    const heldAmount = formatShareAmount(h.shareBalance)
    // Slightly under full balance to avoid insufficient-balance rejects from float noise.
    const amount = formatShareAmount(h.shareBalance * (1 - 1e-9))
    if (parseFloat(amount) <= DUST_SHARES) {
      venueRows.push({
        venue: h.venue.venue,
        label,
        heldAmount,
        sellableAmount: '0',
        status: 'too_small',
        detail: 'Dust balance',
        shares: 0,
      })
      return
    }
    try {
      const quote = await fetchBestVenueSwapQuoteWithDeadline(opts.tatumGet, {
        side: 'sell',
        chain: opts.chain,
        tokenContract: h.venue.contract,
        amount,
        walletAddress: opts.walletAddress,
      }, [h.venue.contract])
      if (quote?.transactionRequest || quote?.executionModel === 'pcsx-dutch') {
        venueRows.push({
          venue: h.venue.venue,
          label,
          heldAmount,
          sellableAmount: amount,
          status: 'ok',
          detail: null,
          shares: parseFloat(amount),
        })
        return
      }
      venueRows.push({
        venue: h.venue.venue,
        label,
        heldAmount,
        sellableAmount: '0',
        status: 'no_liquidity',
        detail: 'No DEX route at this size',
        shares: 0,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const tooSmall = /too small|min|minimum|dust|below/i.test(msg)
      venueRows.push({
        venue: h.venue.venue,
        label,
        heldAmount,
        sellableAmount: '0',
        status: tooSmall ? 'too_small' : 'error',
        detail: shortenVenueError(msg),
        shares: 0,
      })
    }
  }))

  // Stable order: xStock then Ondo for readable UI.
  venueRows.sort((a, b) => a.venue.localeCompare(b.venue))

  const sellable = venueRows.filter(v => v.status === 'ok' && v.shares > 0)
  const total = sellable.reduce((s, v) => s + v.shares, 0)
  const skipped = venueRows.filter(v => v.status !== 'ok')

  let message: string | null = null
  if (sellable.length === 0) {
    const reasons = skipped
      .map(v => `${v.label}: ${v.detail ?? v.status}`)
      .join(' · ')
    message = reasons
      ? `Held ${formatShareAmount(heldTotal)} shares, but nothing is swappable right now — ${reasons}`
      : `Held ${formatShareAmount(heldTotal)} shares, but nothing is swappable right now.`
  } else if (skipped.length > 0) {
    const reasons = skipped
      .map(v => `${v.label} skipped (${v.detail ?? v.status})`)
      .join(' · ')
    message = `Swappable ${formatShareAmount(total)} of ${formatShareAmount(heldTotal)} held — ${reasons}`
  } else if (sellable.length > 1) {
    message = `Max sells ${formatShareAmount(total)} across ${sellable.map(v => v.label).join(' + ')} (two orders).`
  }

  return {
    amount: formatShareAmount(total),
    heldAmount: formatShareAmount(heldTotal),
    multiVenue: sellable.length > 1,
    legs: sellable.length,
    message,
    venues: venueRows.map(({ shares: _shares, ...row }) => row),
  }
}

function shortenVenueError(msg: string): string {
  const trimmed = msg.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= 120) return trimmed
  return `${trimmed.slice(0, 117)}…`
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
