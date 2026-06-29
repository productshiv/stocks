import {
  TARGET_TRADE_CHAIN,
  USDC_BY_CHAIN,
  NATIVE_TOKEN,
  lifiChainId,
  usdcDecimals,
} from './chains.js'
import { fetchOpenOceanSwapQuote } from './dexQuotes.js'
import { normalizeSwapTransaction, enrichQuoteDisplay, extractLifiSourceTransaction, formatRawAmount } from './swapNormalize.js'
import { STOCKS } from './stocks.js'
import { withTimeout } from './timeout.js'
import { getXStockTokenUnitPriceUsd, xstockForContract, xstockSharesToTokenAmount } from './xstockPortfolio.js'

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

const QUOTE_SOURCE_TIMEOUT_MS = 10_000
const SWAP_QUOTE_DEADLINE_MS = 20_000
/** Reject Li.Fi routes with extreme price impact on xStocks. */
const XSTOCK_LIFI_MAX_PRICE_IMPACT = 0.15
/** Minimum fraction of USDC input we must receive back (by DEX token-unit price). */
const MIN_XSTOCK_BUY_OUTPUT_RATIO = 0.85

export interface SwapQuoteResult {
  provider: 'tatum' | 'lifi' | 'openocean'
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

async function getXStockSharePrice(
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
): Promise<number | null> {
  const tokenHuman = parseFloat(formatRawAmount(toAmountRaw, decimals))
  if (!Number.isFinite(tokenHuman) || tokenHuman <= 0) return null
  const price = unitPrice ?? await getXStockTokenUnitPriceUsd(tokenContract)
  if (price == null || price <= 0) return null
  return tokenHuman * price
}

async function filterViableXStockBuyQuotes(
  quotes: SwapQuoteResult[],
  tokenContract: string,
  fromUsd: number,
  buyDecimals: number,
  unitPrice?: number | null,
): Promise<SwapQuoteResult[]> {
  const minOutput = fromUsd * MIN_XSTOCK_BUY_OUTPUT_RATIO
  const scored = await Promise.all(quotes.map(async (quote) => {
    const outputUsd = await estimateXStockBuyOutputUsd(
      tokenContract, quote.toAmount, buyDecimals, unitPrice,
    )
    return { quote, outputUsd }
  }))
  return scored
    .filter(({ outputUsd }) => outputUsd != null && outputUsd >= minOutput)
    .sort((a, b) => (b.outputUsd ?? 0) - (a.outputUsd ?? 0))
    .map(({ quote, outputUsd }) => ({ ...quote, toAmountUsd: String(outputUsd) }))
}

/** Block execution when a refreshed route would deliver far less USDC than the user pays. */
export async function assertViableXStockBuyQuote(opts: {
  tokenContract: string
  amount: string
  toAmount: string
  tokenDecimals?: number
}): Promise<void> {
  const fromUsd = parseFloat(opts.amount)
  if (!Number.isFinite(fromUsd) || fromUsd <= 0) return
  const decimals = opts.tokenDecimals ?? 18
  const outputUsd = await estimateXStockBuyOutputUsd(opts.tokenContract, opts.toAmount, decimals)
  const minOutput = fromUsd * MIN_XSTOCK_BUY_OUTPUT_RATIO
  if (outputUsd == null || outputUsd < minOutput) {
    const pct = outputUsd != null && fromUsd > 0 ? Math.round((outputUsd / fromUsd) * 100) : null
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

function providerRank(provider: SwapQuoteResult['provider'], isXstock: boolean): number {
  if (isXstock) {
    // Prefer Tatum DeFi (Uniswap, etc.) when available; Li.Fi is fallback for thin pools.
    if (provider === 'tatum') return 0
    if (provider === 'openocean') return 1
    if (provider === 'lifi') return 2
    return 3
  }
  if (provider === 'openocean') return 0
  if (provider === 'tatum') return 1
  return 2
}

function sortQuotes(quotes: SwapQuoteResult[], isXstock: boolean): SwapQuoteResult[] {
  return [...quotes].sort((a, b) => {
    const rankDiff = providerRank(a.provider, isXstock) - providerRank(b.provider, isXstock)
    if (rankDiff !== 0) return rankDiff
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

function pickBestQuote(quotes: Array<SwapQuoteResult | null>, isXstock: boolean): SwapQuoteResult | null {
  const valid = quotes.filter((q): q is SwapQuoteResult => q != null && q.transactionRequest != null)
  if (valid.length === 0) return null
  return sortQuotes(valid, isXstock)[0]
}

async function fetchParallelSwapQuotes(
  tatumGet: (path: string) => Promise<unknown>,
  execOpts: Parameters<typeof fetchTatumSwapQuotes>[1],
  isXstock: boolean,
): Promise<SwapQuoteResult[]> {
  const fromUsd = parseFloat(execOpts.amount)
  const fastLifiOnly = isXstock
    && execOpts.side === 'buy'
    && Number.isFinite(fromUsd)
    && fromUsd < RECOMMENDED_XSTOCK_BUY_USD

  if (fastLifiOnly) {
    const lifi = await withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Li.Fi quote', () => fetchLifiSwapQuote({
      ...execOpts,
      maxPriceImpact: XSTOCK_LIFI_MAX_PRICE_IMPACT,
    }))
    return lifi ? [lifi] : []
  }

  const [tatumSettled, openOceanSettled, lifiSettled] = await Promise.allSettled([
    withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Tatum quote', () => fetchTatumSwapQuotes(tatumGet, execOpts)),
    withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'DEX quote', () => fetchOpenOceanSwapQuote(execOpts)),
    withTimeout(QUOTE_SOURCE_TIMEOUT_MS, 'Li.Fi quote', () => fetchLifiSwapQuote({
      ...execOpts,
      maxPriceImpact: isXstock ? XSTOCK_LIFI_MAX_PRICE_IMPACT : undefined,
    })),
  ])

  const tatumQuotes = tatumSettled.status === 'fulfilled' ? tatumSettled.value : []
  const openOcean = openOceanSettled.status === 'fulfilled' ? openOceanSettled.value : null
  const lifi = lifiSettled.status === 'fulfilled' ? lifiSettled.value : null

  return sortQuotes(
    [...tatumQuotes, openOcean, lifi].filter((q): q is SwapQuoteResult => q != null && q.transactionRequest != null),
    isXstock,
  )
}

export async function fetchAllSwapQuotes(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult[]> {
  const execOpts = await resolveSwapExecOpts(tatumGet, opts)
  if (!execOpts) return []

  const sector = STOCKS.find(
    s => s.contract.toLowerCase() === opts.tokenContract.toLowerCase(),
  )?.sector ?? null
  const isXstock = sector === 'xStocks' && opts.chain === TARGET_TRADE_CHAIN

  return fetchParallelSwapQuotes(tatumGet, execOpts, isXstock)
}

async function resolveSwapExecOpts(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<Parameters<typeof fetchTatumSwapQuotes>[1] | null> {
  const isBuy = opts.side === 'buy'
  const xstock = xstockForContract(opts.tokenContract)

  if (!isBuy && xstock && opts.chain !== 'bsc-mainnet') {
    const stockPrice = await getXStockSharePrice(tatumGet, opts.chain, opts.tokenContract)
    if (!stockPrice) return null

    const converted = await xstockSharesToTokenAmount({
      shareAmount: opts.amount,
      tokenAddress: opts.tokenContract,
      stockPriceUsd: stockPrice,
    })
    if (!converted) return null

    if (converted.tokenHuman < MIN_XSTOCK_TOKEN_SELL) {
      const minShares = MIN_XSTOCK_TOKEN_SELL * converted.tokenUnitPriceUsd / stockPrice
      throw new Error(
        `Amount too small to sell — try at least ${minShares.toFixed(6)} shares `
        + `(~$${(minShares * stockPrice).toFixed(2)} of ${xstock.symbol})`,
      )
    }

    return {
      ...opts,
      amount: tokenHumanToAmountString(converted.tokenHuman),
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
  opts: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    tokenDecimals?: number
    amount: string
    walletAddress: string
  },
): Promise<SwapQuoteResult | null> {
  const isBuy = opts.side === 'buy'
  const buyDecimals = isBuy ? (opts.tokenDecimals ?? 18) : usdcDecimals(opts.chain)
  const displayAmount = opts.amount

  const execOpts = await resolveSwapExecOpts(tatumGet, opts)
  if (!execOpts) return null

  const sector = STOCKS.find(
    s => s.contract.toLowerCase() === opts.tokenContract.toLowerCase(),
  )?.sector ?? null
  const isXstock = sector === 'xStocks' && opts.chain === TARGET_TRADE_CHAIN

  const unitPricePromise = isXstock && isBuy
    ? getXStockTokenUnitPriceUsd(opts.tokenContract)
    : Promise.resolve(null)
  const stockPricePromise = isXstock && isBuy
    ? getXStockSharePrice(tatumGet, opts.chain, opts.tokenContract)
    : Promise.resolve(null)

  const [ranked, unitPrice, stockPrice] = await Promise.all([
    fetchParallelSwapQuotes(tatumGet, execOpts, isXstock),
    unitPricePromise,
    stockPricePromise,
  ])

  let candidates = ranked
  if (isXstock && isBuy) {
    const fromUsd = parseFloat(displayAmount)
    if (!Number.isFinite(fromUsd) || fromUsd <= 0) return null
    if (ranked.length === 0) {
      throw new Error(
        `No route for ${xstockForContract(opts.tokenContract)?.symbol ?? 'this stock'} at $${fromUsd.toFixed(2)} — `
        + 'try $10+ USDC.',
      )
    }
    candidates = await filterViableXStockBuyQuotes(
      ranked, opts.tokenContract, fromUsd, buyDecimals, unitPrice,
    )
    if (candidates.length === 0) {
      const bestEffort = ranked[0]
      if (bestEffort) {
        const outputUsd = await estimateXStockBuyOutputUsd(
          opts.tokenContract, bestEffort.toAmount, buyDecimals, unitPrice,
        )
        const pct = outputUsd != null && fromUsd > 0 ? Math.round((outputUsd / fromUsd) * 100) : null
        throw new Error(
          pct != null
            ? `No fair route for ${xstockForContract(opts.tokenContract)?.symbol ?? 'this stock'} — `
              + `best quote only delivers ~$${outputUsd!.toFixed(2)} (${pct}% of your $${fromUsd.toFixed(2)}). `
              + 'Try $10+ USDC or try again later.'
            : 'No fair route for this trade right now — try a larger amount.',
        )
      }
      return null
    }
  }
  const best = candidates[0] ?? null
  if (!best) return null

  let shareEstimate: string | undefined
  if (isXstock && isBuy && stockPrice && stockPrice > 0) {
    const outputUsd = parseFloat(best.toAmountUsd ?? '0')
    if (outputUsd > 0) {
      shareEstimate = (outputUsd / stockPrice).toFixed(6).replace(/\.?0+$/, '')
    }
  }

  const enriched = enrichQuoteDisplay(best, { amount: displayAmount, side: opts.side, sector }, buyDecimals)
  if (shareEstimate) {
    enriched.toAmountHuman = shareEstimate
  }
  return enriched
}

export async function fetchSwapQuoteWithDeadline(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult | null> {
  return withTimeout(SWAP_QUOTE_DEADLINE_MS, 'Swap quote', () => fetchSwapQuote(tatumGet, opts))
}

export async function refreshSwapQuoteByProvider(
  tatumGet: (path: string) => Promise<unknown>,
  provider: SwapQuoteResult['provider'],
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult | null> {
  const execOpts = await resolveSwapExecOpts(tatumGet, opts)
  if (!execOpts) return null

  switch (provider) {
    case 'openocean':
      return fetchOpenOceanSwapQuote(execOpts)
    case 'lifi': {
      const sector = STOCKS.find(
        s => s.contract.toLowerCase() === opts.tokenContract.toLowerCase(),
      )?.sector ?? null
      const isXstock = sector === 'xStocks' && opts.chain === TARGET_TRADE_CHAIN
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
  opts: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    amount: string
    walletAddress: string
  },
): Promise<SwapQuoteResult> {
  const quote = await fetchSwapQuote(tatumGet, opts)
  if (!quote?.transactionRequest) {
    throw new Error('Swap route expired — click Confirm swap again to fetch a fresh quote.')
  }
  return quote
}

export async function fetchSwapQuoteWithDeadline(
  tatumGet: (path: string) => Promise<unknown>,
  opts: Parameters<typeof fetchSwapQuote>[1],
): Promise<SwapQuoteResult | null> {
  return withTimeout(SWAP_QUOTE_DEADLINE_MS, 'Swap quote', () => fetchSwapQuote(tatumGet, opts))
}
