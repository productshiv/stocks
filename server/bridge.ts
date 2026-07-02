import {
  USDC_BY_CHAIN,
  USDT_BY_CHAIN,
  NATIVE_TOKEN,
  BRIDGEABLE_SYMBOLS,
  lifiChainId,
  chainById,
  resolveBridgeDestChain,
} from './chains.js'
import { getActiveChain } from './appSettings.js'
import {
  extractLifiSourceTransaction,
  formatRawAmount,
  normalizeAmountRaw,
  toRawAmount,
  type NormalizedSwapTx,
} from './swapNormalize.js'
import { erc20BalanceRaw, nativeBalanceWei } from './evmRpc.js'
import { type DepositAction } from './depositActions.js'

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

function lifiTokenAddress(address: string): string {
  if (address.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') {
    return NATIVE_TOKEN
  }
  return address
}

function jumperUrl(params: Record<string, string>): string {
  const url = new URL('https://jumper.exchange/')
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v)
  }
  return url.toString()
}

export function isBridgeableDeposit(chainId: string, symbol: string): boolean {
  if (chainId === getActiveChain()) return false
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
  destChain?: string | null
}): Promise<BridgeExecutableQuote | null> {
  const { sourceChain, symbol, walletAddress, contractAddress } = opts
  const fromSymbol = symbol.toUpperCase()
  const destChain = resolveBridgeDestChain({
    sourceChain,
    destChain: opts.destChain,
    activeChain: getActiveChain(),
  })

  if (sourceChain === 'solana-mainnet') return null

  const fromLifi = lifiChainId(sourceChain)
  const toLifi = lifiChainId(destChain)
  if (!fromLifi || !toLifi) return null
  if (!isBridgeableDeposit(sourceChain, symbol)) return null

  const fromTokenAddr = symbolToTokenAddress(sourceChain, symbol, contractAddress)
  const toTokenAddr = USDC_BY_CHAIN[destChain]
  if (!fromTokenAddr || !toTokenAddr) return null

  const decimals = tokenDecimalsForBridge(sourceChain, symbol)
  const fromAmountRaw = opts.amountRaw?.trim()
    ? normalizeAmountRaw(opts.amountRaw, decimals)
    : toRawAmount(opts.amount, decimals)
  const fromAmount = formatRawAmount(fromAmountRaw, decimals)

  const fromToken = lifiTokenAddress(fromTokenAddr)
  const toToken = lifiTokenAddress(toTokenAddr)
  const toDecimals = tokenDecimalsForBridge(destChain, 'USDC')

  const params = new URLSearchParams({
    fromChain: String(fromLifi),
    toChain: String(toLifi),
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
    toChain: String(toLifi),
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
    const tx = extractLifiSourceTransaction(quote, fromLifi)
    if (!tx) return null

    const toAmount = quote.estimate?.toAmount ?? null
    const quoteToDecimals = quote.action?.toToken?.decimals ?? toDecimals
    const sellTokenAddr = quote.action?.fromToken?.address ?? fromTokenAddr
    const sellTokenForApproval = fromToken === NATIVE_TOKEN ? null : sellTokenAddr

    return {
      sourceChain,
      destChain,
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

const MIN_BRIDGE_RAW = 1000n

export async function resolveBridgeExecuteQuote(opts: {
  action: DepositAction
  walletAddress: string
  apiKey: string
}): Promise<BridgeExecutableQuote> {
  const { action, walletAddress, apiKey } = opts
  const decimals = tokenDecimalsForBridge(action.sourceChain, action.symbol)
  const requestedRaw = BigInt(
    normalizeAmountRaw(action.amountRaw ?? action.amount, decimals),
  )

  const tokenAddr = symbolToTokenAddress(action.sourceChain, action.symbol)
  let bridgeRaw = requestedRaw
  if (tokenAddr === NATIVE_TOKEN) {
    const onChain = await nativeBalanceWei(action.sourceChain, apiKey, walletAddress)
    if (onChain < bridgeRaw) bridgeRaw = onChain
  } else if (tokenAddr) {
    const onChain = await erc20BalanceRaw(action.sourceChain, apiKey, tokenAddr, walletAddress)
    if (onChain < bridgeRaw) bridgeRaw = onChain
  }

  if (bridgeRaw < MIN_BRIDGE_RAW) {
    throw new Error(
      `Insufficient ${action.symbol} on ${chainLabel(action.sourceChain)} to bridge `
      + `(need at least ${formatRawAmount(MIN_BRIDGE_RAW.toString(), decimals)}).`,
    )
  }

  const quote = await fetchBridgeExecutableQuote({
    sourceChain: action.sourceChain,
    symbol: action.symbol,
    amount: formatRawAmount(bridgeRaw.toString(), decimals),
    amountRaw: bridgeRaw.toString(),
    walletAddress,
    contractAddress: null,
    destChain: action.destChain,
  })
  if (!quote?.transactionRequest) {
    throw new Error('No bridge route available right now — try again in a minute or use Jumper.')
  }
  return quote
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
