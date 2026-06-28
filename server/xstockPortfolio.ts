import { STOCKS } from './stocks.js'

const XSTOCK_BY_CONTRACT = new Map(
  STOCKS.filter(s => s.sector === 'xStocks').map(s => [s.contract.toLowerCase(), s]),
)

const tokenUnitPriceCache = new Map<string, { price: number; ts: number }>()
const TOKEN_PRICE_TTL = 60_000

export function xstockForContract(contract: string | null | undefined) {
  if (!contract) return null
  return XSTOCK_BY_CONTRACT.get(contract.toLowerCase()) ?? null
}

/** DEX price per on-chain token unit — not per share (Li.Fi/xStock pools use micro-priced units). */
export async function getXStockTokenUnitPriceUsd(contract: string): Promise<number | null> {
  const key = contract.toLowerCase()
  const cached = tokenUnitPriceCache.get(key)
  if (cached && Date.now() - cached.ts < TOKEN_PRICE_TTL) return cached.price

  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${contract}`, {
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const data = await res.json() as { pairs?: Array<{ priceUsd?: string; liquidity?: { usd?: number } }> }
    const priced = (data.pairs ?? [])
      .map(p => ({ price: parseFloat(p.priceUsd ?? '0'), liq: p.liquidity?.usd ?? 0 }))
      .filter(p => p.price > 0)
    if (!priced.length) return null
    priced.sort((a, b) => b.liq - a.liq)
    const price = priced[0].price
    tokenUnitPriceCache.set(key, { price, ts: Date.now() })
    return price
  } catch {
    return null
  }
}

export function sharesToTokenHuman(
  shareAmount: number,
  stockPriceUsd: number,
  tokenUnitPriceUsd: number,
): number | null {
  if (!shareAmount || shareAmount <= 0 || stockPriceUsd <= 0 || tokenUnitPriceUsd <= 0) return null
  return shareAmount * stockPriceUsd / tokenUnitPriceUsd
}

export async function xstockSharesToTokenAmount(opts: {
  shareAmount: string
  tokenAddress: string
  stockPriceUsd: number
}): Promise<{ tokenHuman: number; tokenUnitPriceUsd: number } | null> {
  const shares = parseFloat(opts.shareAmount)
  const tokenUnitPrice = await getXStockTokenUnitPriceUsd(opts.tokenAddress)
  if (tokenUnitPrice == null) return null
  const tokenHuman = sharesToTokenHuman(shares, opts.stockPriceUsd, tokenUnitPrice)
  if (tokenHuman == null) return null
  return { tokenHuman, tokenUnitPriceUsd: tokenUnitPrice }
}

export async function enrichXStockHolding(opts: {
  tokenBalance: number
  stockPriceUsd: number
  tokenAddress: string
}): Promise<{
  shareBalance: number
  valueUsd: number | null
  tokenUnitPriceUsd: number | null
}> {
  const tokenUnitPrice = await getXStockTokenUnitPriceUsd(opts.tokenAddress)
  const valueUsd = tokenUnitPrice != null ? opts.tokenBalance * tokenUnitPrice : null
  const shareBalance = valueUsd != null && opts.stockPriceUsd > 0
    ? valueUsd / opts.stockPriceUsd
    : opts.tokenBalance
  return { shareBalance, valueUsd, tokenUnitPriceUsd: tokenUnitPrice }
}

export async function enrichPortfolioToken(
  t: Record<string, unknown>,
  opts: {
    chain: string
    symbol: string | null
    tokenAddress: string | null
    getNativePrice: (symbol: string) => Promise<number>
    getContractPrice: (chain: string, contract: string) => Promise<number>
  },
): Promise<Record<string, unknown>> {
  const { chain, symbol, tokenAddress } = opts
  try {
    let stockPriceUsd = 0
    if (!tokenAddress) {
      stockPriceUsd = await opts.getNativePrice(chain === 'polygon-mainnet' ? 'POL' : 'ETH')
      const balance = parseFloat(String(t.balance ?? '0'))
      return { ...t, chain, symbol, priceUsd: stockPriceUsd, valueUsd: balance * stockPriceUsd, balanceUnit: 'tokens' }
    }

    const isJunkToken = symbol?.startsWith('TOKEN-')
    if (isJunkToken) {
      const tokenBalance = parseFloat(String(t.balance ?? '0'))
      return {
        ...t,
        chain,
        symbol,
        priceUsd: null,
        valueUsd: null,
        balance: String(tokenBalance),
        balanceUnit: 'tokens',
      }
    }

    stockPriceUsd = await opts.getContractPrice(chain, tokenAddress)
    const tokenBalance = parseFloat(String(t.balance ?? '0'))
    const xstock = xstockForContract(tokenAddress)

    if (xstock) {
      if (chain === 'bsc-mainnet') {
        return {
          ...t,
          chain,
          symbol,
          priceUsd: stockPriceUsd,
          valueUsd: tokenBalance * stockPriceUsd,
          balance: String(tokenBalance),
          balanceUnit: 'shares',
        }
      }
      const { shareBalance, valueUsd } = await enrichXStockHolding({
        tokenBalance,
        stockPriceUsd,
        tokenAddress,
      })
      return {
        ...t,
        chain,
        symbol,
        priceUsd: stockPriceUsd,
        valueUsd,
        balance: String(shareBalance),
        balanceUnit: 'shares',
        onChainTokenBalance: String(tokenBalance),
      }
    }

    return {
      ...t,
      chain,
      symbol,
      priceUsd: stockPriceUsd,
      valueUsd: tokenBalance * stockPriceUsd,
      balanceUnit: 'tokens',
    }
  } catch (err) {
    console.warn(
      `[portfolio] enrich failed ${symbol ?? tokenAddress ?? chain}:`,
      err instanceof Error ? err.message : err,
    )
    return { ...t, chain, symbol, priceUsd: null, valueUsd: null }
  }
}
