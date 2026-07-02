import { getStockTicker } from '../lib/logos'
import type { Stock } from '../types'

export type AssetCategory = 'stock' | 'crypto' | 'etf' | 'index' | 'stablecoin'

/** Broad market indices — SPY, QQQ, Russell, etc. */
const INDEX_SYMBOLS = new Set([
  'SPYx', 'QQQx', 'IWMx', 'IJRx', 'USPXx', 'VOOx', 'FEZx',
])

/** Fund / ETF products whose names omit "ETF". */
const ETF_SYMBOLS = new Set([
  'TQQQx', 'BITXx', 'COPXx', 'GDXx', 'SLVx', 'DAXx',
  'EWGx', 'EWQx', 'EWUx', 'EWYx', 'IEMGx',
  'FAAAx', 'FLBLx', 'FLQMx', 'FSMLx', 'JPSTx', 'JAAAx', 'IQMx',
])

function matchesSymbolSet(symbol: string, set: Set<string>): boolean {
  if (set.has(symbol)) return true
  const ticker = getStockTicker(symbol)
  if (!ticker) return false
  const dotted = ticker.replace(/-/g, '.')
  return set.has(`${ticker}x`) || set.has(`${dotted}x`)
}

export function assetCategory(stock: Pick<Stock, 'symbol' | 'name' | 'sector'>): AssetCategory {
  if (stock.sector === 'Crypto') return 'crypto'
  if (stock.sector === 'Stablecoin') return 'stablecoin'
  if (stock.sector !== 'xStocks') return 'stock'

  if (/\bETF\b/i.test(stock.name) || matchesSymbolSet(stock.symbol, ETF_SYMBOLS)) return 'etf'
  if (
    /\bIndex\b/i.test(stock.name)
    || matchesSymbolSet(stock.symbol, INDEX_SYMBOLS)
    || /^(SP500|Russell 2000|Nasdaq|S&P Small Cap|Vanguard S&P 500)/i.test(stock.name)
  ) return 'index'

  return 'stock'
}

export const MARKET_SECTIONS: { key: AssetCategory; label: string }[] = [
  { key: 'stock', label: 'Stocks' },
  { key: 'crypto', label: 'Crypto' },
  { key: 'etf', label: 'ETFs' },
  { key: 'index', label: 'Indices' },
]

export function matchesMarketCategory(
  stock: Pick<Stock, 'symbol' | 'name' | 'sector'>,
  category: AssetCategory | 'all',
): boolean {
  if (category === 'all') return true
  const cat = assetCategory(stock)
  if (category === 'crypto') return cat === 'crypto' || cat === 'stablecoin'
  return cat === category
}
