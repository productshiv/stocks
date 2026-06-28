import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type SwapRouteUpdate } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'
import {
  assertViableXStockBuyQuote,
  fetchAllSwapQuotes,
  fetchSwapQuote,
  refreshSwapQuoteByProvider,
  type SwapQuoteResult,
} from './swap.js'

export { formatMpcSignError as formatPortalError } from './mpcSign.js'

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
    await assertViableXStockBuyQuote({
      tokenContract: opts.quoteRefresh.tokenContract,
      amount: opts.quoteRefresh.amount,
      toAmount: quote.toAmount,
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
  })
}
