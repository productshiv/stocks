import {
  TARGET_TRADE_CHAIN,
  USDC_BY_CHAIN,
  USDT_BY_CHAIN,
  NATIVE_TOKEN,
  BRIDGEABLE_SYMBOLS,
  lifiChainId,
  chainById,
  TARGET_LIFI_CHAIN_ID,
} from './chains.js'
import { normalizeSwapTransaction, formatRawAmount, type NormalizedSwapTx } from './swapNormalize.js'

const LIFI_BASE = 'https://li.quest/v1'
const INTEGRATOR = process.env.LIFI_INTEGRATOR ?? 'stonks'

export interface BridgeQuoteResult {
  bridgeUrl: string
  toAmount: string | null
  toAmountUsd: string | null
  tool: string | null
  quote: unknown
}

export interface BridgeExecutableQuote {
  sourceChain: string
  destChain: string
  fromSymbol: string
  toSymbol: string
  fromAmount: string
  fromAmountRaw: string
  toAmount: string | null
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  transactionRequest: NormalizedSwapTx | null
  approvalAddress: string | null
  sellToken: string | null
  sellAmountRaw: string | null
  bridgeUrl: string | null
}

interface LifiQuote {
  estimate?: { toAmount?: string; toAmountUSD?: string; approvalAddress?: string }
  action?: { fromToken?: { address?: string; decimals?: number }; fromAmount?: string; toToken?: { address?: string; decimals?: number } }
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

function symbolToTokenAddress(chainId: string, symbol: string, contractAddress?: string | null): string | null {
  const upper = symbol.toUpperCase()
  if (upper === 'USDC') return USDC_BY_CHAIN[chainId] ?? null
  if (upper === 'USDT') return USDT_BY_CHAIN[chainId] ?? null
  if (upper === 'BNB' || upper === 'ETH' || upper === 'WETH' || upper === 'POL' || upper === 'MATIC' || upper === 'MON') {
    return NATIVE_TOKEN
  }
  if (contractAddress && contractAddress.startsWith('0x')) return contractAddress
  return null
}

export function tokenDecimalsForBridge(chainId: string, symbol: string): number {
  const upper = symbol.toUpperCase()
  if (upper === 'USDC' || upper === 'USDT') {
    if (chainId === 'bsc-mainnet') return 18
    return 6
  }
  return 18
}

function toRawAmount(human: string, decimals: number): string {
  const [whole, frac = ''] = human.split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  return (BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0')).toString()
}

function lifiTokenAddress(address: string): string {
  if (address.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') {
    return NATIVE_TOKEN
  }
  return address
}

function extractLifiTransaction(quote: LifiQuote, chainId: number): NormalizedSwapTx | null {
  const direct = normalizeSwapTransaction(quote.transactionRequest, chainId)
  if (direct) return direct

  const steps = quote.includedSteps ?? []
  for (let i = steps.length - 1; i >= 0; i--) {
    const tx = normalizeSwapTransaction(steps[i]?.transactionRequest, chainId)
    if (tx) return tx
  }
  return null
}

function jumperUrl(params: Record<string, string>): string {
  const url = new URL('https://jumper.exchange/')
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v)
  }
  return url.toString()
}

export function isBridgeableDeposit(chainId: string, symbol: string): boolean {
  if (chainId === TARGET_TRADE_CHAIN) return false
  if (!BRIDGEABLE_SYMBOLS.has(symbol.toUpperCase())) return false
  return symbolToTokenAddress(chainId, symbol) !== null || chainId === 'solana-mainnet'
}

export function isInAppBridgeable(sourceChain: string, symbol: string): boolean {
  if (sourceChain === 'solana-mainnet') return false
  return isBridgeableDeposit(sourceChain, symbol)
}

export async function fetchBridgeQuote(opts: {
  sourceChain: string
  symbol: string
  amountRaw: string
  fromAddress: string
  contractAddress?: string | null
}): Promise<BridgeQuoteResult | null> {
  const executable = await fetchBridgeExecutableQuote({
    sourceChain: opts.sourceChain,
    symbol: opts.symbol,
    amount: '',
    amountRaw: opts.amountRaw,
    walletAddress: opts.fromAddress,
    contractAddress: opts.contractAddress,
  })
  if (!executable) return null
  return {
    bridgeUrl: executable.bridgeUrl ?? '',
    toAmount: executable.toAmount,
    toAmountUsd: executable.toAmountUsd,
    tool: executable.tool,
    quote: null,
  }
}

export async function fetchBridgeExecutableQuote(opts: {
  sourceChain: string
  symbol: string
  amount: string
  amountRaw?: string | null
  walletAddress: string
  contractAddress?: string | null
}): Promise<BridgeExecutableQuote | null> {
  const { sourceChain, symbol, walletAddress, contractAddress } = opts
  const fromSymbol = symbol.toUpperCase()

  if (sourceChain === 'solana-mainnet') return null

  const fromLifi = lifiChainId(sourceChain)
  if (!fromLifi) return null
  if (!isBridgeableDeposit(sourceChain, symbol)) return null

  const fromTokenAddr = symbolToTokenAddress(sourceChain, symbol, contractAddress)
  if (!fromTokenAddr) return null

  const decimals = tokenDecimalsForBridge(sourceChain, symbol)
  const fromAmountRaw = opts.amountRaw?.trim()
    ? opts.amountRaw
    : toRawAmount(opts.amount, decimals)
  const fromAmount = opts.amount || formatRawAmount(fromAmountRaw, decimals)

  const fromToken = lifiTokenAddress(fromTokenAddr)
  const toToken = USDC_BY_CHAIN[TARGET_TRADE_CHAIN]!
  const toDecimals = tokenDecimalsForBridge(TARGET_TRADE_CHAIN, 'USDC')

  const params = new URLSearchParams({
    fromChain: String(fromLifi),
    toChain: String(TARGET_LIFI_CHAIN_ID),
    fromToken,
    toToken,
    fromAmount: fromAmountRaw,
    fromAddress: walletAddress,
    toAddress: walletAddress,
    integrator: INTEGRATOR,
    slippage: '0.03',
    order: 'CHEAPEST',
  })

  const bridgeUrl = jumperUrl({
    fromChain: String(fromLifi),
    toChain: String(TARGET_LIFI_CHAIN_ID),
    fromToken,
    toToken,
    fromAmount: fromAmountRaw,
    fromAddress: walletAddress,
  })

  try {
    const res = await fetch(`${LIFI_BASE}/quote?${params}`, {
      signal: AbortSignal.timeout(25_000),
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null

    const quote = await res.json() as LifiQuote
    const tx = extractLifiTransaction(quote, fromLifi)
    if (!tx) return null

    const toAmount = quote.estimate?.toAmount ?? null
    const quoteToDecimals = quote.action?.toToken?.decimals ?? toDecimals
    const sellTokenAddr = quote.action?.fromToken?.address ?? fromTokenAddr
    const sellTokenForApproval = fromToken === NATIVE_TOKEN ? null : sellTokenAddr

    return {
      sourceChain,
      destChain: TARGET_TRADE_CHAIN,
      fromSymbol,
      toSymbol: 'USDC',
      fromAmount,
      fromAmountRaw,
      toAmount,
      toAmountHuman: toAmount ? formatRawAmount(toAmount, quoteToDecimals) : '',
      toAmountUsd: quote.estimate?.toAmountUSD ?? null,
      tool: quote.tool ?? 'lifi',
      transactionRequest: tx,
      approvalAddress: quote.estimate?.approvalAddress ?? null,
      sellToken: sellTokenForApproval,
      sellAmountRaw: quote.action?.fromAmount ?? fromAmountRaw,
      bridgeUrl,
    }
  } catch {
    return null
  }
}

export function publicBridgeQuotePayload(quote: BridgeExecutableQuote) {
  return {
    sourceChain: quote.sourceChain,
    destChain: quote.destChain,
    fromSymbol: quote.fromSymbol,
    toSymbol: quote.toSymbol,
    fromAmount: quote.fromAmount,
    fromAmountRaw: quote.fromAmountRaw,
    toAmount: quote.toAmount,
    toAmountHuman: quote.toAmountHuman,
    toAmountUsd: quote.toAmountUsd,
    tool: quote.tool,
    transactionRequest: quote.transactionRequest,
    approvalAddress: quote.approvalAddress,
    sellToken: quote.sellToken,
    sellAmountRaw: quote.sellAmountRaw,
    bridgeUrl: quote.bridgeUrl,
  }
}

export function chainLabel(chainId: string): string {
  return chainById(chainId)?.label ?? chainId.replace('-mainnet', '')
}
