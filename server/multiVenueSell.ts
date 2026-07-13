import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { alternateVenuesForContract } from './venues.js'
import { erc20BalanceRaw, rawToHuman } from './evmRpc.js'
import { resolveSwapExecuteQuote } from './swap.js'
import { runSwapSignInBackground } from './swapExecute.js'
import { completeSwapJob, failSwapJob, createSwapJob, linkSwapJobActivity } from './swapJobs.js'
import { recordActivity } from './activity.js'

const DUST_SHARES = 1e-8

export interface SellLeg {
  tokenContract: string
  amount: string
  venue: 'xstock' | 'ondo'
  humanBalance: number
}

/**
 * Split a sell across held venues when the requested share amount exceeds any single
 * venue balance (e.g. Max with both NVDAx + NVDAon). Returns one leg when a single
 * venue covers the amount.
 */
export async function planSellLegs(opts: {
  chain: string
  tokenContract: string
  amount: string
  walletAddress: string
  apiKey: string
}): Promise<SellLeg[]> {
  const requested = parseFloat(opts.amount)
  if (!Number.isFinite(requested) || requested <= 0) return []

  const venues = alternateVenuesForContract(opts.tokenContract, opts.chain)
  if (venues.length <= 1) {
    return [{
      tokenContract: opts.tokenContract,
      amount: opts.amount,
      venue: venues[0]?.venue ?? 'xstock',
      humanBalance: requested,
    }]
  }

  const held: Array<Omit<SellLeg, 'amount'>> = []
  for (const v of venues) {
    try {
      const raw = await erc20BalanceRaw(opts.chain, opts.apiKey, v.contract, opts.walletAddress)
      const human = rawToHuman(raw, v.decimals)
      if (human > DUST_SHARES) {
        held.push({
          tokenContract: v.contract,
          venue: v.venue,
          humanBalance: human,
        })
      }
    } catch {
      // skip venue
    }
  }

  if (held.length === 0) return []

  // Prefer draining the larger holding first.
  held.sort((a, b) => b.humanBalance - a.humanBalance)

  let remaining = requested
  const legs: SellLeg[] = []
  for (const h of held) {
    if (remaining <= DUST_SHARES) break
    const take = Math.min(remaining, h.humanBalance)
    if (take <= DUST_SHARES) continue
    legs.push({
      tokenContract: h.tokenContract,
      amount: formatShareAmount(take),
      venue: h.venue,
      humanBalance: h.humanBalance,
    })
    remaining -= take
  }

  return legs
}

function formatShareAmount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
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
