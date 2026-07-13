import {
  TARGET_TRADE_CHAIN,
  USDC_BY_CHAIN,
  NATIVE_TOKEN,
  lifiChainId,
  usdcDecimals,
} from './chains.js'
import { fetchAllDexQuotes, refreshDexQuoteByProvider, type DexProviderId } from './dex/index.js'
import { normalizeSwapTransaction, enrichQuoteDisplay, extractLifiSourceTransaction, formatRawAmount } from './swapNormalize.js'
import { STOCKS } from './stocks.js'
import { withTimeout } from './timeout.js'
import { getXStockTokenUnitPriceUsd, xstockForContract, sharesToTokenHuman } from './xstockPortfolio.js'
import { venueForContract, alternateVenuesForContract, type StockVenue } from './venues.js'

/** xStock OR Ondo token on the traded chain — both track a stock 1:1 and get fair-value scoring. */
function tokenizedStockVenue(contract: string, chain: string): StockVenue | null {
  const v = venueForContract(contract)
  return v && v.chain === chain ? v : null
}

function tokenizedStockSymbol(contract: string): string {
  return venueForContract(contract)?.symbol ?? 'this stock'
}

const LIFI_BASE = 'https://li.quest/v1'
const INTEGRATOR = process.env.LIFI_INTEGRATOR ?? 'stonks'

/** Map internal chain ids to Tatum DeFi API slugs. */
const TATUM_CHAIN: Record<string, string> = {
  'bsc-mainnet': 'bsc-mainnet',
  'base-mainnet': 'base-mainnet',
  'ethereum-mainnet': 'ethereum-mainnet',
  'arb-one-mainnet': 'arbitrum-one-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
}

const QUOTE_SOURCE_TIMEOUT_MS = 8_000
const SWAP_QUOTE_DEADLINE_MS = 20_000
/** Reject Li.Fi routes with extreme price impact on xStocks. */
const XSTOCK_LIFI_MAX_PRICE_IMPACT = 0.15
/** Minimum fraction of USDC input we must receive back (by DEX token-unit price). */
const MIN_XSTOCK_BUY_OUTPUT_RATIO = 0.85
/** Reject quotes implying far more USD out than USDC in (bad aggregator math / honeypot routes). */
const MAX_XSTOCK_BUY_OUTPUT_RATIO = 1.02

export type SwapProviderId = DexProviderId | 'tatum' | 'lifi'

export interface SwapQuoteResult {
  provider: SwapProviderId
  fromAmount: string
  toAmount: string
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt: number | null
  executionModel: string | null
  mevProtected: boolean
  transactionRequest: {
    to: string
    data: string
    value: string
    gasLimit?: string
    chainId?: number
  } | null
  approvalAddress: string | null
  sellToken: string | null
  sellAmountRaw: string | null
  quote: unknown
  /** Token contract this quote trades (may differ from the request when best venue = Ondo). */
  tokenContract?: string
  tokenDecimals?: number
  /** Which tokenized-stock venue won: 'xstock' | 'ondo' (undefined for non-stock swaps). */
  venue?: 'xstock' | 'ondo'
  /** Commission collected inside this swap tx (0x swapFee) — no follow-on transfer needed. */
  commissionEmbedded?: boolean
}

/** Gross buy amount + fee params for providers that embed commission in the swap (0x). */
export interface BuyCommissionGross {
  wallet: string
  bps: number
  grossAmount: string
}

export type SwapQuoteOpts = {
  side: 'buy' | 'sell'
  chain: string
  tokenContract: string
  tokenDecimals?: number
  amount: string
  walletAddress: string
  slippageBps?: number
  buyCommissionGross?: BuyCommissionGross | null
}

interface TatumSwapRate {
  protocol: string
  kind: string
  executionModel: string
  sellAmount: string
  buyAmount: string
  limitAmount: string
  fee: string
  expiresAt: number
  mevProtected: boolean
  payload?: {
    protocolData?: Record<string, unknown>
  }
}

interface LifiQuote {
  estimate?: { toAmount?: string; toAmountUSD?: string; approvalAddress?: string }
  action?: { fromToken?: { address?: string }; fromAmount?: string }
  tool?: string
  transactionRequest?: {
    to?: string
    data?: string
    value?: string
    gasLimit?: string
    chainId?: number
  }
  includedSteps?: Array<{
    transactionRequest?: {
      to?: string
      data?: string
      value?: string
      gasLimit?: string
      chainId?: number
    }
  }>
}

function toRawAmount(human: string, decimals: number): string {
  const [whole, frac = ''] = human.split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  return (BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0')).toString()
}

/** Enough precision for large xStock token counts (e.g. 455677.7). */
function tokenHumanToAmountString(tokenHuman: number): string {
  if (!Number.isFinite(tokenHuman) || tokenHuman <= 0) return '0'
  return tokenHuman.toFixed(6).replace(/\.?0+$/, '') || '0'
}

export async function getXStockSharePrice(
  tatumGet: (path: string) => Promise<unknown>,
  chain: string,
  contract: string,
): Promise<number | null> {
  try {
    const data = await tatumGet(
      `/v4/data/rate/contract?chain=${chain}&contractAddress=${contract}&basePair=USD`,
    ) as { value?: string }
    const v = parseFloat(data?.value ?? '0')
    return v > 0 ? v : null
  } catch {
    return null
  }
}

/** Li.Fi NVDAx pools need ~1000+ on-chain token units; below that returns no route. */
const MIN_XSTOCK_TOKEN_SELL = 1000
/** Suggested in UI — viability is enforced by MIN_XSTOCK_BUY_OUTPUT_RATIO, not this floor. */
export const RECOMMENDED_XSTOCK_BUY_USD = 10

async function estimateXStockBuyOutputUsd(
  tokenContract: string,
  toAmountRaw: string,
  decimals: number,
  unitPrice?: number | null,
  stockPriceUsd?: number | null,
): Promise<number | null> {
  const tokenHuman = parseFloat(formatRawAmount(toAmountRaw, decimals))
  if (!Number.isFinite(tokenHuman) || tokenHuman <= 0) return null
  if (stockPriceUsd != null && stockPriceUsd > 0) {
    return tokenHuman * stockPriceUsd
  }
  const price = unitPrice ?? await getXStockTokenUnitPriceUsd(tokenContract)
  if (price == null || price <= 0) return null
  return tokenHuman * price
}

function formatOutputPercent(outputUsd: number, fromUsd: number): string {
  if (fromUsd <= 0) return '0'
  const pct = (outputUsd / fromUsd) * 100
  if (pct > 0 && pct < 1) return '<1'
  if (pct < 10) return pct.toFixed(1).replace(/\.0$/, '')
  return String(Math.round(pct))
}

async function xStockBuyOutputUsd(
  quote: SwapQuoteResult,
  fromUsd: number,
  tokenContract: string,
  buyDecimals: number,
  unitPrice?: number | null,
  stockPriceUsd?: number | null,
): Promise<number | null> {
  // PancakeSwap X RFQ: USDC in is priced ~1:1 into the xStock token (matches pancakeswap.finance UI).
  if (quote.provider === 'pancakeswap' && quote.executionModel === 'pcsx-dutch') {
    return fromUsd
  }
  if (quote.toAmountUsd) {
    const preset = parseFloat(quote.toAmountUsd)
    if (Number.isFinite(preset) && preset > 0) return preset
  }
  return estimateXStockBuyOutputUsd(
    tokenContract, quote.toAmount, buyDecimals, unitPrice, stockPriceUsd,
  )
}

async function scoreXStockBuyQuotes(
  quotes: SwapQuoteResult[],
  tokenContract: string,
  fromUsd: number,
  buyDecimals: number,
  unitPrice?: number | null,
  stockPriceUsd?: number | null,
): Promise<Array<{ quote: SwapQuoteResult; outputUsd: number | null }>> {
  return Promise.all(quotes.map(async quote => ({
    quote,
    outputUsd: await xStockBuyOutputUsd(
      quote, fromUsd, tokenContract, buyDecimals, unitPrice, stockPriceUsd,
    ),
  })))
}

function formatNoViableXStockRouteError(
  symbol: string,
  fromUsd: number,
  scored: Array<{ quote: SwapQuoteResult; outputUsd: number | null }>,
): string {
  const minOutput = fromUsd * MIN_XSTOCK_BUY_OUTPUT_RATIO
  const maxOutput = fromUsd * MAX_XSTOCK_BUY_OUTPUT_RATIO

  const realistic = scored.filter(
    s => s.outputUsd != null && s.outputUsd <= maxOutput,
  )
  const bestLow = realistic
    .filter(s => s.outputUsd! < minOutput)
    .sort((a, b) => (b.outputUsd ?? 0) - (a.outputUsd ?? 0))[0]

  if (bestLow?.outputUsd != null) {
    const pct = formatOutputPercent(bestLow.outputUsd, fromUsd)
    return `No fair route for ${symbol} — best quote delivers ~$${bestLow.outputUsd.toFixed(2)} `
      + `(${pct}% of your $${fromUsd.toFixed(2)}). Try $10+ USDC.`
  }

  const suspicious = scored.some(s => s.outputUsd != null && s.outputUsd > maxOutput)
  if (suspicious) {
    return `No trustworthy route for ${symbol} right now — DEX quotes look inconsistent. Try $10+ USDC.`
  }

  return `No fair route for ${symbol} at $${fromUsd.toFixed(2)} — try $10+ USDC or again later.`
}

async function filterViableXStockBuyQuotes(
  quotes: SwapQuoteResult[],
  tokenContract: string,
  fromUsd: number,
  buyDecimals: number,
  unitPrice?: number | null,
  stockPriceUsd?: number | null,
): Promise<SwapQuoteResult[]> {
  const minOutput = fromUsd * MIN_XSTOCK_BUY_OUTPUT_RATIO
  const maxOutput = fromUsd * MAX_XSTOCK_BUY_OUTPUT_RATIO
  const scored = await scoreXStockBuyQuotes(
    quotes, tokenContract, fromUsd, buyDecimals, unitPrice, stockPriceUsd,
  )
  return scored
    .filter(({ outputUsd }) =>
      outputUsd != null && outputUsd >= minOutput && outputUsd <= maxOutput,
    )
    .sort((a, b) => (b.outputUsd ?? 0) - (a.outputUsd ?? 0))
    .map(({ quote, outputUsd }) => ({ ...quote, toAmountUsd: String(outputUsd) }))
}

/** Block execution when a refreshed route would deliver far less USDC than the user pays. */
export async function assertViableXStockBuyQuote(opts: {
  tokenContract: string
  amount: string
  toAmount: string
  tokenDecimals?: number
  stockPriceUsd?: number | null
  provider?: SwapQuoteResult['provider']
  executionModel?: SwapQuoteResult['executionModel']
}): Promise<void> {
  const fromUsd = parseFloat(opts.amount)
  if (!Number.isFinite(fromUsd) || fromUsd <= 0) return
  const decimals = opts.tokenDecimals ?? 18
  const outputUsd = await xStockBuyOutputUsd(
    {
      provider: opts.provider ?? 'tatum',
      executionModel: opts.executionModel ?? null,
      toAmount: opts.toAmount,
      toAmountUsd: null,
    } as SwapQuoteResult,
    fromUsd,
    opts.tokenContract,
    decimals,
    null,
    opts.stockPriceUsd,
  )
  const minOutput = fromUsd * MIN_XSTOCK_BUY_OUTPUT_RATIO
  const maxOutput = fromUsd * MAX_XSTOCK_BUY_OUTPUT_RATIO
  if (outputUsd == null) {
    throw new Error('Route expired — output could not be verified. Get a new quote.')
  }
  if (outputUsd > maxOutput) {
    throw new Error('Route expired — quote looks unreliable. Get a new quote.')
  }
  if (outputUsd < minOutput) {
    const pct = fromUsd > 0 ? formatOutputPercent(outputUsd, fromUsd) : null
    throw new Error(
      pct != null
        ? `Route expired — would only deliver ~$${outputUsd.toFixed(2)} (${pct}% of $${fromUsd.toFixed(2)}). Get a new quote.`
        : 'Route expired — output could not be verified. Get a new quote.',
    )
  }
}

function lifiTokenAddress(address: string): string {
  if (address.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') {
    return NATIVE_TOKEN
  }
  return address
}

function extractApproval(
  protocolData: Record<string, unknown> | undefined,
  sellToken: string,
  sellAmountRaw: string,
): { approvalAddress: string; sellToken: string; sellAmountRaw: string } | null {
  if (!protocolData) return null
  const spender = protocolData.approvalAddress
    ?? protocolData.allowanceTarget
    ?? protocolData.spender
    ?? protocolData.router
  if (!spender || typeof spender !== 'string') return null
  return {
    approvalAddress: spender,
    sellToken,
    sellAmountRaw: String(protocolData.sellAmount ?? protocolData.amount ?? sellAmountRaw),
  }
}

function extractTransaction(protocolData: Record<string, unknown> | undefined): SwapQuoteResult['transactionRequest'] {
  if (!protocolData) return null

  const to = protocolData.to ?? protocolData.target ?? protocolData.router
  const data = protocolData.data ?? protocolData.calldata ?? protocolData.callData
  if (!to || !data) return null

  return {
    to: String(to),
    data: String(data),
    value: String(protocolData.value ?? '0'),
    gasLimit: protocolData.gas != null ? String(protocolData.gas) : undefined,
  }
}

function rankAllSwapQuotes(quotes: SwapQuoteResult[]): SwapQuoteResult[] {
  return [...quotes].sort((a, b) => {
    try {
      const diff = BigInt(b.toAmount) - BigInt(a.toAmount)
      if (diff > 0n) return 1
      if (diff < 0n) return -1
      return 0
    } catch {
      return 0
    }
  })
}

/**
 * Sells have no downstream viability check (unlike buys), so one provider returning a
 * wildly inflated USDC output would win the ranking. Drop such outliers: with 3+ quotes,
 * discard any whose output exceeds 5× the median.
 */
function dropSellOutliers(quotes: SwapQuoteResult[]): SwapQuoteResult[] {
  if (quotes.length < 3) return quotes
  const outs: number[] = []
  for (const q of quotes) {
    try { outs.push(Number(BigInt(q.toAmount))) } catch { /* skip */ }
  }
  if (outs.length < 3) return quotes
  const sorted = [...outs].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  if (!(median > 0)) return quotes
  const ceiling = median * 5
  return quotes.filter(q => {
    try { return Number(BigInt(q.toAmount)) <= ceiling } catch { return true }
  })
}

async function fetchParallelSwapQuotes(
  tatumGet: (path: string) => Promise<unknown>,
  execOpts: SwapQuoteOpts,
  isXstock: boolean,
): Promise<SwapQuoteResult[]> {
  const dexReq = {
    side: execOpts.side,
    chain: execOpts.chain,
    tokenContract: execOpts.tokenContract,
    tokenDecimals: execOpts.tokenDecimals,
    amount: execOpts.amount,
    walletAddress: execOpts.walletAddress,
    slippageBps: execOpts.slippageBps,
    buyCommission: execOpts.buyCommissionGross ?? null,
  }

  // Commission buys must bundle fee + swap in one tx (0x swapFee). A follow-on USDC
  // transfer costs extra gas and can fail if the user swapped their entire balance.
  if (execOpts.side === 'buy' && execOpts.buyCommissionGross) {
    if (!process.env.ZEROX_API_KEY) {
      throw new Error(
        'Bundled commission requires ZEROX_API_KEY — add it in Coolify env and redeploy.',
      )
    }
    const zerox = await refreshDexQuoteByProvider('zerox', dexReq)
    if (!zerox?.transactionRequest || !zerox.commissionEmbedded) {
      throw new Error(
        'No 0x route with bundled commission right now — try again or a slightly larger amount.',
      )
    }
    return [zerox]
  }

  const [tatumSettled, dexSettled, lifiSettled] = await Promise.allSettled(
    isXstock
      ? [
        withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Tatum quote', () => fetchTatumSwapQuotes(tatumGet, execOpts)),
        withTimeout(QUOTE_SOURCE_TIMEOUT_MS, '0x quote', () => refreshDexQuoteByProvider('zerox', dexReq)),
        withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Li.Fi quote', () => fetchLifiSwapQuote({
          ...execOpts,
          maxPriceImpact: XSTOCK_LIFI_MAX_PRICE_IMPACT,
        })),
      ]
      : [
        withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Tatum quote', () => fetchTatumSwapQuotes(tatumGet, execOpts)),
        withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'DEX quotes', () => fetchAllDexQuotes(dexReq)),
        withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Li.Fi quote', () => fetchLifiSwapQuote({ ...execOpts })),
      ],
  )

  const tatumQuotes = tatumSettled.status === 'fulfilled' ? tatumSettled.value : []
  const dexQuotes = dexSettled.status === 'fulfilled' ? dexSettled.value : []
  const lifi = lifiSettled.status === 'fulfilled' ? lifiSettled.value : null

  let quotes = [...tatumQuotes, ...dexQuotes, lifi]
    .filter((q): q is SwapQuoteResult => q != null && q.transactionRequest != null)
  if (execOpts.side === 'sell') quotes = dropSellOutliers(quotes)

  return rankAllSwapQuotes(quotes)
}

export async function fetchAllSwapQuotes(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult[]> {
  const execOpts = await resolveSwapExecOpts(tatumGet, opts)
  if (!execOpts) return []

  const isXstock = tokenizedStockVenue(opts.tokenContract, opts.chain) != null

  return fetchParallelSwapQuotes(tatumGet, execOpts, isXstock)
}

async function resolveSwapExecOpts(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<Parameters<typeof fetchTatumSwapQuotes>[1] | null> {
  const isBuy = opts.side === 'buy'
  const xstock = xstockForContract(opts.tokenContract)

  if (!isBuy && xstock && opts.chain !== 'bsc-mainnet') {
    const [stockPrice, unitPrice] = await Promise.all([
      getXStockSharePrice(tatumGet, opts.chain, opts.tokenContract),
      getXStockTokenUnitPriceUsd(opts.tokenContract),
    ])
    if (!stockPrice || unitPrice == null) return null

    const shares = parseFloat(opts.amount)
    const tokenHuman = sharesToTokenHuman(shares, stockPrice, unitPrice)
    if (tokenHuman == null) return null

    if (tokenHuman < MIN_XSTOCK_TOKEN_SELL) {
      const minShares = MIN_XSTOCK_TOKEN_SELL * unitPrice / stockPrice
      throw new Error(
        `Amount too small to sell — try at least ${minShares.toFixed(6)} shares `
        + `(~$${(minShares * stockPrice).toFixed(2)} of ${xstock.symbol})`,
      )
    }

    return {
      ...opts,
      amount: tokenHumanToAmountString(tokenHuman),
      tokenDecimals: 18,
    }
  }

  return opts
}

export async function fetchTatumSwapQuotes(
  tatumGet: (path: string) => Promise<unknown>,
  opts: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    tokenDecimals?: number
    amount: string
    walletAddress: string
    slippageBps?: number
  },
): Promise<SwapQuoteResult[]> {
  const chain = TATUM_CHAIN[opts.chain] ?? TATUM_CHAIN[TARGET_TRADE_CHAIN]
  const usdc = USDC_BY_CHAIN[opts.chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  const tokenDecimals = opts.tokenDecimals ?? 18

  const isBuy = opts.side === 'buy'
  const sellToken = isBuy ? usdc : opts.tokenContract
  const buyToken = isBuy ? opts.tokenContract : usdc
  const sellDecimals = isBuy ? usdcDecimals(opts.chain) : tokenDecimals
  const amount = toRawAmount(opts.amount, sellDecimals)

  const params = new URLSearchParams({
    sellToken,
    buyToken,
    amount,
    fromAddress: opts.walletAddress,
    chain,
    kind: 'sell',
    slippageBps: String(opts.slippageBps ?? 500),
  })

  try {
    const quotes = await tatumGet(`/v4/data/defi/swaps/quotes?${params}`) as TatumSwapRate[]
    if (!Array.isArray(quotes) || quotes.length === 0) return []

    const results: SwapQuoteResult[] = []
    for (const q of quotes) {
      const tx = normalizeSwapTransaction(extractTransaction(q.payload?.protocolData) ?? undefined)
      if (!tx) continue
      const approval = extractApproval(q.payload?.protocolData, isBuy ? usdc : opts.tokenContract, amount)
      results.push({
        provider: 'tatum',
        fromAmount: opts.amount,
        toAmount: q.buyAmount,
        toAmountHuman: '',
        toAmountUsd: null,
        tool: q.protocol,
        expiresAt: q.expiresAt,
        executionModel: q.executionModel,
        mevProtected: q.mevProtected,
        transactionRequest: tx,
        approvalAddress: approval?.approvalAddress ?? null,
        sellToken: approval?.sellToken ?? (isBuy ? usdc : opts.tokenContract),
        sellAmountRaw: approval?.sellAmountRaw ?? amount,
        quote: q,
      })
    }

    return results.sort((a, b) => {
      if (a.executionModel === 'instant' && b.executionModel !== 'instant') return -1
      if (b.executionModel === 'instant' && a.executionModel !== 'instant') return 1
      try {
        const diff = BigInt(b.toAmount) - BigInt(a.toAmount)
        if (diff > 0n) return 1
        if (diff < 0n) return -1
      } catch { /* keep order */ }
      return 0
    })
  } catch {
    return []
  }
}

async function fetchTatumSwapQuote(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchTatumSwapQuotes>[1],
): Promise<SwapQuoteResult | null> {
  const quotes = await fetchTatumSwapQuotes(tatumGet, opts)
  return quotes[0] ?? null
}

async function fetchLifiSwapQuote(opts: {
  side: 'buy' | 'sell'
  chain: string
  tokenContract: string
  tokenDecimals?: number
  amount: string
  walletAddress: string
  maxPriceImpact?: number
}): Promise<SwapQuoteResult | null> {
  const chainId = lifiChainId(opts.chain) ?? lifiChainId(TARGET_TRADE_CHAIN)
  if (!chainId) return null

  const usdc = USDC_BY_CHAIN[opts.chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  const tokenDecimals = opts.tokenDecimals ?? 18
  const isBuy = opts.side === 'buy'
  const sellToken = lifiTokenAddress(isBuy ? usdc : opts.tokenContract)
  const buyToken = lifiTokenAddress(isBuy ? opts.tokenContract : usdc)
  const sellDecimals = isBuy ? usdcDecimals(opts.chain) : tokenDecimals
  const fromAmount = toRawAmount(opts.amount, sellDecimals)

  const params = new URLSearchParams({
    fromChain: String(chainId),
    toChain: String(chainId),
    fromToken: sellToken,
    toToken: buyToken,
    fromAmount,
    fromAddress: opts.walletAddress,
    toAddress: opts.walletAddress,
    integrator: INTEGRATOR,
    slippage: '0.05',
    order: 'CHEAPEST',
  })
  if (opts.maxPriceImpact != null) {
    params.set('maxPriceImpact', String(opts.maxPriceImpact))
  }

  try {
    const res = await fetch(`${LIFI_BASE}/quote?${params}`, {
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null

    const quote = await res.json() as LifiQuote
    const tx = extractLifiSourceTransaction(quote, chainId)
    if (!tx) return null

    return {
      provider: 'lifi',
      fromAmount: opts.amount,
      toAmount: quote.estimate?.toAmount ?? '0',
      toAmountHuman: '',
      toAmountUsd: quote.estimate?.toAmountUSD ?? null,
      tool: quote.tool ?? 'lifi',
      expiresAt: null,
      executionModel: 'instant',
      mevProtected: false,
      transactionRequest: tx,
      approvalAddress: quote.estimate?.approvalAddress ?? null,
      sellToken: quote.action?.fromToken?.address ?? (isBuy ? usdc : opts.tokenContract),
      sellAmountRaw: quote.action?.fromAmount ?? fromAmount,
      quote,
    }
  } catch {
    return null
  }
}

export async function fetchSwapQuote(
  tatumGet: (path: string) => Promise<unknown>,
  opts: SwapQuoteOpts,
): Promise<SwapQuoteResult | null> {
  const isBuy = opts.side === 'buy'
  const buyDecimals = isBuy ? (opts.tokenDecimals ?? 18) : usdcDecimals(opts.chain)
  const displayAmount = opts.amount
  const isXstock = tokenizedStockVenue(opts.tokenContract, opts.chain) != null

  // Fast path: bundled-commission buys need only a single 0x quote (no viability re-score).
  if (isBuy && opts.buyCommissionGross) {
    const execOpts = await resolveSwapExecOpts(tatumGet, opts)
    if (!execOpts) return null
    const ranked = await fetchParallelSwapQuotes(tatumGet, execOpts, isXstock)
    const best = ranked[0]
    if (!best?.transactionRequest) return null
    const sector = isXstock
      ? 'xStocks'
      : (STOCKS.find(s => s.contract.toLowerCase() === opts.tokenContract.toLowerCase())?.sector ?? null)
    const enriched = enrichQuoteDisplay(best, { amount: displayAmount, side: opts.side, sector }, buyDecimals)
    if (isXstock) {
      enriched.toAmountHuman = formatRawAmount(best.toAmount, buyDecimals).replace(/\.?0+$/, '') || undefined
    }
    const venue = tokenizedStockVenue(opts.tokenContract, opts.chain)
    return {
      ...enriched,
      tokenContract: opts.tokenContract,
      tokenDecimals: opts.tokenDecimals ?? (venue?.decimals ?? undefined),
      venue: venue?.venue,
    }
  }

  const execOpts = await resolveSwapExecOpts(tatumGet, opts)
  if (!execOpts) return null

  // Tokenized stocks (xStock + Ondo) use the fair-value / share display path.
  const sector = isXstock
    ? 'xStocks'
    : (STOCKS.find(s => s.contract.toLowerCase() === opts.tokenContract.toLowerCase())?.sector ?? null)

  const stockPricePromise = isXstock && isBuy
    ? getXStockSharePrice(tatumGet, opts.chain, opts.tokenContract)
    : Promise.resolve(null)

  const [ranked, stockPrice] = await Promise.all([
    fetchParallelSwapQuotes(tatumGet, execOpts, isXstock),
    stockPricePromise,
  ])

  let candidates = ranked
  if (isXstock && isBuy) {
    const fromUsd = parseFloat(displayAmount)
    if (!Number.isFinite(fromUsd) || fromUsd <= 0) return null
    const pcsQuotes = ranked.filter(q => q.provider === 'pancakeswap')
    const quotePool = pcsQuotes.length > 0 ? pcsQuotes : ranked
    if (quotePool.length === 0) {
      throw new Error(
        `No route for ${tokenizedStockSymbol(opts.tokenContract)} at $${fromUsd.toFixed(2)} — `
        + 'try $10+ USDC.',
      )
    }
    if (quotePool.length === 1 && quotePool[0].commissionEmbedded) {
      candidates = quotePool
    } else {
      candidates = await filterViableXStockBuyQuotes(
        quotePool, opts.tokenContract, fromUsd, buyDecimals, null, stockPrice,
      )
    }
    if (candidates.length === 0) {
      const scored = await scoreXStockBuyQuotes(
        quotePool, opts.tokenContract, fromUsd, buyDecimals, null, stockPrice,
      )
      throw new Error(formatNoViableXStockRouteError(
        tokenizedStockSymbol(opts.tokenContract),
        fromUsd,
        scored,
      ))
    }
  }
  const best = candidates[0] ?? null
  if (!best) return null

  let shareEstimate: string | undefined
  if (isXstock && isBuy) {
    if (best.provider === 'pancakeswap' || best.executionModel === 'pcsx-dutch') {
      shareEstimate = formatRawAmount(best.toAmount, buyDecimals)
        .replace(/\.?0+$/, '') || undefined
    } else if (stockPrice && stockPrice > 0) {
      const outputUsd = parseFloat(best.toAmountUsd ?? '0')
      if (outputUsd > 0) {
        shareEstimate = (outputUsd / stockPrice).toFixed(6).replace(/\.?0+$/, '')
      }
    }
  }

  const enriched = enrichQuoteDisplay(best, { amount: displayAmount, side: opts.side, sector }, buyDecimals)
  if (shareEstimate) {
    enriched.toAmountHuman = shareEstimate
  }
  const venue = tokenizedStockVenue(opts.tokenContract, opts.chain)
  return {
    ...enriched,
    tokenContract: opts.tokenContract,
    tokenDecimals: opts.tokenDecimals ?? (venue?.decimals ?? undefined),
    venue: venue?.venue,
  }
}

/** Output USD used to compare venues (buy: USDC value received; sell: USDC out). */
function quoteComparableUsd(quote: SwapQuoteResult, side: 'buy' | 'sell'): number {
  if (side === 'sell') {
    // Sells output USDC — higher toAmount (raw USDC) is better.
    try { return Number(BigInt(quote.toAmount)) } catch { /* fall through */ }
  }
  const usd = quote.toAmountUsd != null ? parseFloat(quote.toAmountUsd) : NaN
  return Number.isFinite(usd) ? usd : -Infinity
}

/**
 * Auto-select the best venue (Backed xStock vs Ondo) for a tokenized stock by quoting
 * every venue for the same underlying ticker and returning whichever delivers more value.
 * Buys compare all venues; sells only consider venues the user actually holds (heldContracts).
 * Non-stock swaps fall through to the single-contract path.
 */
export async function fetchBestVenueSwapQuote(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
  heldContracts?: string[],
): Promise<SwapQuoteResult | null> {
  // Bundled-commission buys route through 0x on the requested contract only — quoting
  // alternate venues (e.g. Ondo) doubles latency for no benefit.
  if (opts.buyCommissionGross) {
    return fetchSwapQuote(tatumGet, opts)
  }

  const venues = alternateVenuesForContract(opts.tokenContract, opts.chain)
  if (venues.length <= 1) {
    return fetchSwapQuote(tatumGet, opts)
  }

  let candidates = venues
  if (opts.side === 'sell' && heldContracts && heldContracts.length > 0) {
    const held = new Set(heldContracts.map(c => c.toLowerCase()))
    const owned = venues.filter(v => held.has(v.contract.toLowerCase()))
    candidates = owned.length > 0 ? owned : [venues[0]]
  }
  if (candidates.length === 1) {
    return fetchSwapQuote(tatumGet, { ...opts, tokenContract: candidates[0].contract, tokenDecimals: candidates[0].decimals })
  }

  const settled = await Promise.allSettled(
    candidates.map(v => fetchSwapQuote(tatumGet, {
      ...opts,
      tokenContract: v.contract,
      tokenDecimals: v.decimals,
    })),
  )

  const quotes = settled
    .map(s => (s.status === 'fulfilled' ? s.value : null))
    .filter((q): q is SwapQuoteResult => q != null)

  if (quotes.length === 0) {
    // Surface the most informative rejection (e.g. "No fair route …").
    const firstReject = settled.find(s => s.status === 'rejected') as PromiseRejectedResult | undefined
    if (firstReject) throw firstReject.reason
    return null
  }

  quotes.sort((a, b) => quoteComparableUsd(b, opts.side) - quoteComparableUsd(a, opts.side))
  return quotes[0]
}

export async function fetchSwapQuoteWithDeadline(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult | null> {
  return withTimeout(SWAP_QUOTE_DEADLINE_MS, 'Swap quote', () => fetchSwapQuote(tatumGet, opts))
}

export async function fetchBestVenueSwapQuoteWithDeadline(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
  heldContracts?: string[],
): Promise<SwapQuoteResult | null> {
  return withTimeout(SWAP_QUOTE_DEADLINE_MS, 'Swap quote', () => fetchBestVenueSwapQuote(tatumGet, opts, heldContracts))
}

export async function refreshSwapQuoteByProvider(
  tatumGet: (path: string) => Promise<unknown>,
  provider: SwapQuoteResult['provider'],
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult | null> {
  const execOpts = await resolveSwapExecOpts(tatumGet, opts)
  if (!execOpts) return null

  switch (provider) {
    case 'pancakeswap':
    case 'kyber':
    case 'sushiswap':
    case 'openocean':
    case 'paraswap':
    case 'zerox':
      return refreshDexQuoteByProvider(provider, {
        side: execOpts.side,
        chain: execOpts.chain,
        tokenContract: execOpts.tokenContract,
        tokenDecimals: execOpts.tokenDecimals,
        amount: execOpts.amount,
        walletAddress: execOpts.walletAddress,
        slippageBps: execOpts.slippageBps,
        buyCommission: execOpts.buyCommissionGross ?? null,
      })
    case 'lifi': {
      const isXstock = tokenizedStockVenue(opts.tokenContract, opts.chain) != null
      return fetchLifiSwapQuote({
        ...execOpts,
        maxPriceImpact: isXstock ? XSTOCK_LIFI_MAX_PRICE_IMPACT : undefined,
      })
    }
    case 'tatum': {
      const quotes = await fetchTatumSwapQuotes(tatumGet, execOpts)
      return quotes[0] ?? null
    }
    default:
      return null
  }
}

export async function resolveSwapExecuteQuote(
  tatumGet: (path: string) => Promise<unknown>,
  opts: SwapQuoteOpts,
): Promise<SwapQuoteResult> {
  const quote = await fetchSwapQuote(tatumGet, opts)
  if (!quote) {
    throw new Error('Swap route expired — click Confirm swap again to fetch a fresh quote.')
  }
  if (!quote.transactionRequest && quote.executionModel !== 'pcsx-dutch') {
    throw new Error('Swap route expired — click Confirm swap again to fetch a fresh quote.')
  }
  return quote
}
