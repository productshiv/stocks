import {
  TARGET_TRADE_CHAIN,
  USDC_BY_CHAIN,
  NATIVE_TOKEN,
  BRIDGEABLE_SYMBOLS,
  lifiChainId,
  chainById,
  TARGET_LIFI_CHAIN_ID,
} from './chains.js'

const LIFI_BASE = 'https://li.quest/v1'
const INTEGRATOR = process.env.LIFI_INTEGRATOR ?? 'stonks'

export interface BridgeQuoteResult {
  bridgeUrl: string
  toAmount: string | null
  toAmountUsd: string | null
  tool: string | null
  quote: unknown
}

function symbolToTokenAddress(chainId: string, symbol: string, contractAddress?: string | null): string | null {
  const upper = symbol.toUpperCase()
  if (upper === 'USDC') return USDC_BY_CHAIN[chainId] ?? null
  if (upper === 'USDT') {
    const usdt: Record<string, string> = {
      'ethereum-mainnet': '0xdac17f958d2ee523a2206206994597c13d831ec7',
      'base-mainnet': '0xfde4C96c859ac6Dcc4778a067bD0B29D4Bd81149',
      'arb-one-mainnet': '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
      'polygon-mainnet': '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
    }
    return usdt[chainId] ?? null
  }
  if (upper === 'ETH' || upper === 'WETH' || upper === 'POL' || upper === 'MATIC' || upper === 'MON') {
    return NATIVE_TOKEN
  }
  if (contractAddress && contractAddress.startsWith('0x')) return contractAddress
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

export async function fetchBridgeQuote(opts: {
  sourceChain: string
  symbol: string
  amountRaw: string
  fromAddress: string
  contractAddress?: string | null
}): Promise<BridgeQuoteResult | null> {
  const { sourceChain, symbol, amountRaw, fromAddress, contractAddress } = opts

  if (sourceChain === 'solana-mainnet') {
    return {
      bridgeUrl: 'https://app.debridge.finance/',
      toAmount: null,
      toAmountUsd: null,
      tool: 'debridge',
      quote: null,
    }
  }

  const fromLifi = lifiChainId(sourceChain)
  if (!fromLifi) return null

  const fromToken = symbolToTokenAddress(sourceChain, symbol, contractAddress)
  if (!fromToken) return null

  const toToken = USDC_BY_CHAIN[TARGET_TRADE_CHAIN] ?? NATIVE_TOKEN

  const params = new URLSearchParams({
    fromChain: String(fromLifi),
    toChain: String(TARGET_LIFI_CHAIN_ID),
    fromToken,
    toToken,
    fromAmount: amountRaw,
    fromAddress,
    toAddress: fromAddress,
    integrator: INTEGRATOR,
    slippage: '0.03',
  })

  try {
    const res = await fetch(`${LIFI_BASE}/quote?${params}`, {
      signal: AbortSignal.timeout(20_000),
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) {
      return {
        bridgeUrl: jumperUrl({
          fromChain: String(fromLifi),
          toChain: String(TARGET_LIFI_CHAIN_ID),
          fromToken,
          toToken,
          fromAmount: amountRaw,
          fromAddress,
        }),
        toAmount: null,
        toAmountUsd: null,
        tool: null,
        quote: null,
      }
    }

    const quote = await res.json() as {
      estimate?: { toAmount?: string; toAmountUSD?: string }
      tool?: string
      action?: { fromToken?: { decimals?: number } }
    }

    return {
      bridgeUrl: jumperUrl({
        fromChain: String(fromLifi),
        toChain: String(TARGET_LIFI_CHAIN_ID),
        fromToken,
        toToken,
        fromAmount: amountRaw,
        fromAddress,
      }),
      toAmount: quote.estimate?.toAmount ?? null,
      toAmountUsd: quote.estimate?.toAmountUSD ?? null,
      tool: quote.tool ?? null,
      quote,
    }
  } catch {
    return {
      bridgeUrl: jumperUrl({
        fromChain: String(fromLifi),
        toChain: String(TARGET_LIFI_CHAIN_ID),
        fromToken,
        toToken,
        fromAmount: amountRaw,
        fromAddress,
      }),
      toAmount: null,
      toAmountUsd: null,
      tool: null,
      quote: null,
    }
  }
}

export function chainLabel(chainId: string): string {
  return chainById(chainId)?.label ?? chainId.replace('-mainnet', '')
}
