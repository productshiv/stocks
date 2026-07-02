import { STOCKS } from './stocks.js'
import { ONDO_STOCKS, ONDO_STOCK_CHAIN } from './ondoStocks.js'
import { type StockVenue, venueForContract } from './venues.js'

/** Sector label for all tokenized equities in the browse catalog (xStock, Ondo, future venues). */
export const TOKENIZED_STOCK_SECTOR = 'xStocks'

export interface TradableStock {
  /** Display / API symbol — xStock form when available, else plain US ticker. */
  symbol: string
  /** Underlying US equity ticker (AAPL, NVDA, BRK-B). */
  ticker: string
  name: string
  contract: string
  chain: string
  sector: typeof TOKENIZED_STOCK_SECTOR
  /** All venue contracts for this ticker on `chain` (used for best-quote routing). */
  venueContracts: string[]
}

function tickerKey(ticker: string): string {
  return ticker.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Resolve any catalog or venue symbol to the underlying US ticker. */
export function underlyingTicker(symbol: string): string | null {
  const s = symbol.trim()
  if (!s) return null
  const catalog = tradableStockBySymbol(s)
  if (catalog) return catalog.ticker
  const v = venueForContract(s)
  if (v) return v.ticker
  if (/x$/i.test(s) && s.length > 1) return s.replace(/x$/i, '').replace(/\./g, '-')
  if (/on$/i.test(s) && s.length > 2) return s.replace(/on$/i, '')
  if (/^[A-Z][A-Z0-9.-]{0,9}$/i.test(s)) return s.toUpperCase().replace(/\./g, '-')
  return null
}

export function isTokenizedStockSector(sector: string | null | undefined): boolean {
  return sector === TOKENIZED_STOCK_SECTOR
}

function cleanOndoName(name: string): string {
  return name
    .replace(/\s*\(Ondo Tokenized\)\s*/gi, '')
    .replace(/\s+xStock\s*$/i, '')
    .trim()
}

function buildVenueMaps(chain: string) {
  const xstockVenues = STOCKS
    .filter(s => s.sector === 'xStocks' && s.chain === chain)
    .map(s => ({
      venue: 'xstock' as const,
      symbol: s.symbol,
      ticker: s.symbol.replace(/x$/i, '').replace(/\./g, '-'),
      name: s.name,
      contract: s.contract.toLowerCase(),
      decimals: 18,
      chain: s.chain,
    }))

  const ondoVenues = ONDO_STOCKS
    .filter(() => ONDO_STOCK_CHAIN === chain)
    .map(o => ({
      venue: 'ondo' as const,
      symbol: o.symbol,
      ticker: o.ticker,
      name: o.name,
      contract: o.contract.toLowerCase(),
      decimals: o.decimals,
      chain: ONDO_STOCK_CHAIN,
    }))

  const byTicker = new Map<string, StockVenue[]>()
  for (const v of [...xstockVenues, ...ondoVenues]) {
    const key = tickerKey(v.ticker)
    const list = byTicker.get(key) ?? []
    list.push(v)
    byTicker.set(key, list)
  }
  return byTicker
}

let catalogCache: { chain: string; entries: TradableStock[]; bySymbol: Map<string, TradableStock> } | null = null

/** Full deduplicated browse catalog — one row per underlying ticker, max venue coverage. */
export function getTradableCatalog(chain = ONDO_STOCK_CHAIN): TradableStock[] {
  if (catalogCache?.chain === chain) return catalogCache.entries

  const byTicker = buildVenueMaps(chain)
  const entries: TradableStock[] = []

  for (const venues of byTicker.values()) {
    const onChain = venues.filter(v => v.chain === chain)
    if (!onChain.length) continue

    const xstock = onChain.find(v => v.venue === 'xstock')
    const primary = xstock ?? onChain[0]
    const ticker = primary.ticker

    entries.push({
      symbol: xstock?.symbol ?? ticker,
      ticker,
      name: cleanOndoName(xstock?.name ?? primary.name),
      contract: primary.contract,
      chain,
      sector: TOKENIZED_STOCK_SECTOR,
      venueContracts: onChain.map(v => v.contract),
    })
  }

  entries.sort((a, b) => a.symbol.localeCompare(b.symbol))

  const bySymbol = new Map<string, TradableStock>()
  for (const e of entries) {
    bySymbol.set(e.symbol.toUpperCase(), e)
    bySymbol.set(e.ticker.toUpperCase(), e)
    for (const c of e.venueContracts) {
      const v = venueForContract(c)
      if (v) bySymbol.set(v.symbol.toUpperCase(), e)
    }
  }

  catalogCache = { chain, entries, bySymbol }
  return entries
}

export function tradableStockBySymbol(symbol: string): TradableStock | null {
  getTradableCatalog()
  return catalogCache?.bySymbol.get(symbol.trim().toUpperCase()) ?? null
}
