import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type SwapRouteUpdate } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'
import { fetchSwapQuote, fetchTatumSwapQuotes, type SwapQuoteResult } from './swap.js'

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

  async function loadAltQuotes(): Promise<SwapQuoteResult[]> {
    if (!opts.quoteRefresh || !opts.tatumGet) return []
    if (altQuotes?.length) return altQuotes
    const tatum = await fetchTatumSwapQuotes(opts.tatumGet, opts.quoteRefresh)
    if (tatum.length > 0) {
      altQuotes = tatum
      return tatum
    }
    const single = await fetchSwapQuote(opts.tatumGet, opts.quoteRefresh)
    altQuotes = single ? [single] : []
    return altQuotes
  }

  async function pullFreshRoute(): Promise<SwapRouteUpdate> {
    if (!opts.quoteRefresh || !opts.tatumGet) {
      return { tx, approvalAddress, sellToken, sellAmountRaw }
    }
    const pool = await loadAltQuotes()
    if (pool.length === 0) {
      throw new Error('No market for this trade right now — try again or use a larger amount.')
    }
    const quote = pool[altIndex % pool.length]
    altIndex += 1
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
    beforeMainTx: opts.quoteRefresh && opts.tatumGet ? pullFreshRoute : undefined,
  })
}
