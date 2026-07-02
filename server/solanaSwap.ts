import { USDC_BY_CHAIN, usdcDecimals } from './chains.js'
import { getActiveChain } from './appSettings.js'
import { fetchJupiterQuote, fetchJupiterSwapTransaction, type JupiterQuote } from './jupiter.js'
import { toRawAmount } from './swapNormalize.js'
import { STOCKS } from './stocks.js'

/** xStocks on Solana use 8 decimal places in Jupiter routing. */
const XSTOCK_DECIMALS = 8

export interface SolanaSwapQuoteResult {
  provider: 'jupiter'
  fromAmount: string
  toAmount: string
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  solanaTransaction: string
  jupiterQuote: JupiterQuote
}

function formatHuman(raw: string, decimals: number): string {
  try {
    const bi = BigInt(raw)
    const base = 10n ** BigInt(decimals)
    const whole = bi / base
    const frac = bi % base
    if (frac === 0n) return whole.toString()
    const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '')
    return `${whole}.${fracStr}`
  } catch {
    return raw
  }
}

function routeLabel(quote: JupiterQuote): string {
  const plan = quote.routePlan
  if (!Array.isArray(plan) || plan.length === 0) return 'Jupiter'
  const labels = plan
    .map(step => (step as { swapInfo?: { label?: string } })?.swapInfo?.label)
    .filter((l): l is string => typeof l === 'string' && l.length > 0)
  return labels.length > 0 ? labels.join(' → ') : 'Jupiter'
}

export async function fetchSolanaSwapQuote(opts: {
  side: 'buy' | 'sell'
  chain: string
  tokenMint: string
  amount: string
  walletAddress: string
  tokenDecimals?: number
}): Promise<SolanaSwapQuoteResult | null> {
  if (opts.chain !== getActiveChain() && opts.chain !== 'solana-mainnet') return null

  const usdc = USDC_BY_CHAIN['solana-mainnet']
  if (!usdc) return null

  const isBuy = opts.side === 'buy'
  const sellDecimals = isBuy ? usdcDecimals('solana-mainnet') : (opts.tokenDecimals ?? XSTOCK_DECIMALS)
  const amountRaw = toRawAmount(opts.amount, sellDecimals)
  const inputMint = isBuy ? usdc : opts.tokenMint
  const outputMint = isBuy ? opts.tokenMint : usdc

  const jupiterQuote = await fetchJupiterQuote({
    inputMint,
    outputMint,
    amount: amountRaw,
    slippageBps: 100,
  })

  const solanaTransaction = await fetchJupiterSwapTransaction(jupiterQuote, opts.walletAddress)
  const outDecimals = isBuy ? XSTOCK_DECIMALS : usdcDecimals('solana-mainnet')
  const fromUsd = parseFloat(opts.amount)

  return {
    provider: 'jupiter',
    fromAmount: opts.amount,
    toAmount: jupiterQuote.outAmount,
    toAmountHuman: formatHuman(jupiterQuote.outAmount, outDecimals),
    toAmountUsd: isBuy && !Number.isNaN(fromUsd) ? String(fromUsd) : null,
    tool: routeLabel(jupiterQuote),
    solanaTransaction,
    jupiterQuote,
  }
}

export function publicSolanaSwapQuotePayload(quote: SolanaSwapQuoteResult) {
  return {
    provider: quote.provider,
    fromAmount: quote.fromAmount,
    toAmount: quote.toAmount,
    toAmountHuman: quote.toAmountHuman,
    toAmountUsd: quote.toAmountUsd,
    tool: quote.tool,
    solanaTransaction: quote.solanaTransaction,
    transactionRequest: null,
    approvalAddress: null,
    sellToken: null,
    sellAmountRaw: null,
  }
}

export function stockMintForSymbol(symbol: string): string | null {
  const stock = STOCKS.find(s => s.symbol === symbol && s.chain === getActiveChain())
  return stock?.contract ?? null
}
