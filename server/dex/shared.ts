import { TARGET_TRADE_CHAIN, USDC_BY_CHAIN, lifiChainId, usdcDecimals } from '../chains.js'
import { normalizeSwapTransaction, toRawAmount } from '../swapNormalize.js'
import type { DexQuoteRequest, DexSwapQuote } from './types.js'

const OPENOCEAN_CHAIN_SLUG: Record<string, string> = {
  'ethereum-mainnet': 'eth',
  'bsc-mainnet': 'bsc',
  'base-mainnet': 'base',
  'arb-one-mainnet': 'arbitrum',
  'polygon-mainnet': 'polygon',
}

const KYBER_CHAIN_SLUG: Record<string, string> = {
  'ethereum-mainnet': 'ethereum',
  'bsc-mainnet': 'bsc',
  'base-mainnet': 'base',
  'arb-one-mainnet': 'arbitrum',
  'polygon-mainnet': 'polygon',
}

export function evmChainId(chain: string): number | null {
  return lifiChainId(chain)
}

export function openOceanChainSlug(chain: string): string | null {
  return OPENOCEAN_CHAIN_SLUG[chain] ?? null
}

export function kyberChainSlug(chain: string): string | null {
  return KYBER_CHAIN_SLUG[chain] ?? null
}

export function resolveTradeTokens(req: DexQuoteRequest): {
  usdc: string
  isBuy: boolean
  sellToken: string
  buyToken: string
  sellDecimals: number
  buyDecimals: number
  sellAmountRaw: string
} | null {
  const usdc = USDC_BY_CHAIN[req.chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  if (!usdc) return null
  const tokenDecimals = req.tokenDecimals ?? 18
  const isBuy = req.side === 'buy'
  const sellToken = isBuy ? usdc : req.tokenContract
  const buyToken = isBuy ? req.tokenContract : usdc
  const sellDecimals = isBuy ? usdcDecimals(req.chain) : tokenDecimals
  const buyDecimals = isBuy ? tokenDecimals : usdcDecimals(req.chain)
  const sellAmountRaw = toRawAmount(req.amount, sellDecimals)
  return { usdc, isBuy, sellToken, buyToken, sellDecimals, buyDecimals, sellAmountRaw }
}

export async function dexJsonFetch<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 10_000,
): Promise<T | null> {
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
    })
    if (!res.ok) return null
    return await res.json() as T
  } catch {
    return null
  }
}

export function buildDexQuote(opts: {
  provider: DexSwapQuote['provider']
  req: DexQuoteRequest
  toAmount: string
  toAmountUsd?: string | null
  tool?: string | null
  tx: { to: string; data: string; value?: string; gasLimit?: string; chainId?: number } | null
  approvalAddress?: string | null
  sellToken?: string
  sellAmountRaw?: string
  quote?: unknown
  commissionEmbedded?: boolean
}): DexSwapQuote | null {
  const tx = normalizeSwapTransaction(opts.tx ?? undefined, opts.tx?.chainId)
  if (!tx) return null
  const tokens = resolveTradeTokens(opts.req)
  if (!tokens) return null
  const fromAmount = opts.commissionEmbedded && opts.req.buyCommission
    ? opts.req.buyCommission.grossAmount
    : opts.req.amount
  return {
    provider: opts.provider,
    fromAmount,
    toAmount: opts.toAmount,
    toAmountHuman: '',
    toAmountUsd: opts.toAmountUsd ?? null,
    tool: opts.tool ?? opts.provider,
    expiresAt: null,
    executionModel: 'instant',
    mevProtected: false,
    transactionRequest: tx,
    approvalAddress: opts.approvalAddress ?? opts.tx?.to ?? null,
    sellToken: opts.sellToken ?? tokens.sellToken,
    sellAmountRaw: opts.sellAmountRaw ?? tokens.sellAmountRaw,
    quote: opts.quote ?? null,
    commissionEmbedded: opts.commissionEmbedded,
  }
}

export function slippagePercent(req: DexQuoteRequest): number {
  return (req.slippageBps ?? 50) / 100
}
