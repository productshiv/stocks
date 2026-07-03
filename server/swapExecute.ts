import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type SwapRouteUpdate } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'
import {
  assertViableXStockBuyQuote,
  fetchAllSwapQuotes,
  fetchSwapQuote,
  getXStockSharePrice,
  refreshSwapQuoteByProvider,
  type SwapQuoteResult,
} from './swap.js'
import {
  executePcsXSwap,
  extractPcsXOrder,
  isPcsXSwapQuote,
} from './pancakeswapX.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'
import { sendBuyCommission } from './commission.js'
import { recordActivity } from './activity.js'

export { formatMpcSignError as formatPortalError } from './mpcSign.js'

/** Brokerage commission to collect after a buy settles (USDC transfer to the house wallet). */
export interface SwapCommission {
  toAddress: string
  /** USDC amount to transfer (human string). */
  usdcAmount: string
  /** Ticker of the asset the commission was charged on (for the activity ledger). */
  symbol?: string | null
}

async function runPancakeSwapXJob(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  walletAddress: string
  share: string
  apiKey: string
  quoteProvider?: SwapQuoteResult['provider'] | null
  quoteRefresh?: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    amount: string
    walletAddress: string
  }
  tatumGet?: (path: string) => Promise<unknown>
}): Promise<void> {
  if (!opts.quoteRefresh || !opts.tatumGet) {
    throw new Error('PancakeSwap quote expired — try again.')
  }

  const provider = opts.quoteProvider ?? 'pancakeswap'
  const quote = provider === 'pancakeswap'
    ? await refreshSwapQuoteByProvider(opts.tatumGet, 'pancakeswap', opts.quoteRefresh)
    : await fetchSwapQuote(opts.tatumGet, opts.quoteRefresh)

  if (!quote || !isPcsXSwapQuote(quote)) {
    throw new Error('PancakeSwap quote expired — try again.')
  }
  if (opts.quoteRefresh.side === 'buy') {
    const stockPriceUsd = opts.tatumGet
      ? await getXStockSharePrice(
        opts.tatumGet, opts.quoteRefresh.chain, opts.quoteRefresh.tokenContract,
      )
      : null
    await assertViableXStockBuyQuote({
      tokenContract: opts.quoteRefresh.tokenContract,
      amount: opts.quoteRefresh.amount,
      toAmount: quote.toAmount,
      stockPriceUsd,
      provider: quote.provider,
      executionModel: quote.executionModel,
    })
  }

  const order = extractPcsXOrder(quote.quote)
  if (!order || !quote.sellToken || !quote.sellAmountRaw) {
    throw new Error('PancakeSwap order data missing — try again.')
  }

  const hash = await executePcsXSwap({
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    chain: opts.chain,
    walletAddress: opts.walletAddress,
    share: opts.share,
    apiKey: opts.apiKey,
    order,
    sellToken: quote.sellToken,
    sellAmountRaw: quote.sellAmountRaw,
  })
  completeSwapJob(opts.jobId, hash)
}

function toRouteUpdate(quote: SwapQuoteResult): SwapRouteUpdate {
  if (!quote.transactionRequest) throw new Error('No market route right now — try again shortly.')
  return {
    tx: quote.transactionRequest,
    approvalAddress: quote.approvalAddress,
    sellToken: quote.sellToken,
    sellAmountRaw: quote.sellAmountRaw,
  }
}

export async function runSwapSignInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  tx: SwapRouteUpdate['tx']
  walletAddress: string
  share: string
  apiKey: string
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  quoteProvider?: SwapQuoteResult['provider'] | null
  quoteRefresh?: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    amount: string
    walletAddress: string
  }
  commission?: SwapCommission | null
  tatumGet?: (path: string) => Promise<unknown>
}): Promise<void> {
  let tx = opts.tx
  let approvalAddress = opts.approvalAddress
  let sellToken = opts.sellToken
  let sellAmountRaw = opts.sellAmountRaw
  let altQuotes: SwapQuoteResult[] | null = null
  let altIndex = 0
  let activeProvider: SwapQuoteResult['provider'] | null = opts.quoteProvider ?? null

  async function loadAltQuotes(): Promise<SwapQuoteResult[]> {
    if (!opts.quoteRefresh || !opts.tatumGet) return []
    if (altQuotes?.length) return altQuotes
    const pool = await fetchAllSwapQuotes(opts.tatumGet, opts.quoteRefresh)
    if (pool.length > 0) {
      altQuotes = pool
      return pool
    }
    const single = await fetchSwapQuote(opts.tatumGet, opts.quoteRefresh)
    altQuotes = single ? [single] : []
    return altQuotes
  }

  async function validateRouteQuote(quote: SwapQuoteResult): Promise<void> {
    if (!opts.quoteRefresh || opts.quoteRefresh.side !== 'buy') return
    const stockPriceUsd = opts.tatumGet
      ? await getXStockSharePrice(
        opts.tatumGet, opts.quoteRefresh.chain, opts.quoteRefresh.tokenContract,
      )
      : null
    await assertViableXStockBuyQuote({
      tokenContract: opts.quoteRefresh.tokenContract,
      amount: opts.quoteRefresh.amount,
      toAmount: quote.toAmount,
      stockPriceUsd,
      provider: quote.provider,
      executionModel: quote.executionModel,
    })
  }

  async function pullFreshRoute(intent: 'refresh' | 'alternate'): Promise<SwapRouteUpdate> {
    if (!opts.quoteRefresh || !opts.tatumGet) {
      return { tx, approvalAddress, sellToken, sellAmountRaw }
    }

    const pool = await loadAltQuotes()
    if (pool.length === 0) {
      throw new Error('No market for this trade right now — try again or use a larger amount.')
    }

    if (intent === 'alternate') {
      altIndex += 1
      activeProvider = pool[altIndex % pool.length]?.provider ?? activeProvider
    } else if (!activeProvider) {
      activeProvider = pool[0]?.provider ?? null
    }

    if (activeProvider) {
      const fresh = await refreshSwapQuoteByProvider(opts.tatumGet, activeProvider, opts.quoteRefresh)
      if (fresh?.transactionRequest) {
        await validateRouteQuote(fresh)
        const route = toRouteUpdate(fresh)
        tx = route.tx
        approvalAddress = route.approvalAddress
        sellToken = route.sellToken
        sellAmountRaw = route.sellAmountRaw
        return route
      }
    }

    const quote = pool[altIndex % pool.length]
    activeProvider = quote.provider
    await validateRouteQuote(quote)
    const route = toRouteUpdate(quote)
    tx = route.tx
    approvalAddress = route.approvalAddress
    sellToken = route.sellToken
    sellAmountRaw = route.sellAmountRaw
    return route
  }

  if (opts.quoteProvider === 'pancakeswap') {
    try {
      await runPancakeSwapXJob(opts)
    } catch (err) {
      const { formatMpcSignError } = await import('./mpcSign.js')
      failSwapJob(opts.jobId, formatMpcSignError(err, 'swap', opts.chain))
    }
    return
  }

  const commission = opts.commission
  await runMpcSignJob({
    jobId: opts.jobId,
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    chain: opts.chain,
    tx,
    walletAddress: opts.walletAddress,
    share: opts.share,
    apiKey: opts.apiKey,
    approvalAddress,
    sellToken,
    sellAmountRaw,
    logPrefix: 'swap',
    releaseJobOnSubmit: true,
    beforeMainTx: opts.quoteRefresh && opts.tatumGet ? pullFreshRoute : undefined,
    // After the buy settles, collect the brokerage commission as a follow-on USDC
    // transfer. Best-effort: runMpcSignJob swallows onSuccess errors so a failed fee
    // collection never fails the user's trade (they already received their asset).
    onSuccess: commission ? async () => {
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
      console.log(`[swap] job ${opts.jobId.slice(0, 8)} commission ${commission.usdcAmount} USDC → ${commission.toAddress.slice(0, 10)}… ${hash.slice(0, 12)}…`)
      // Ledger entry for the collected fee (powers the admin Activity/commissions view).
      void recordActivity({
        walletAddress: opts.walletAddress,
        chain: opts.chain,
        type: 'commission',
        status: 'confirmed',
        symbol: commission.symbol ?? 'USDC',
        amount: commission.usdcAmount,
        usdValue: commission.usdcAmount,
        txHash: hash,
        meta: { recipient: commission.toAddress },
      })
    } : undefined,
  })
}
