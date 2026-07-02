import { STOCKS, XSTOCK_SYMBOLS } from './stocks.js'
import { ONDO_STOCKS, ONDO_STOCK_CHAIN } from './ondoStocks.js'

/**
 * A tradable venue for one underlying stock ticker. The app can hold and route through
 * either the Backed xStock or the Ondo Global Markets token — whichever gives the best
 * quote. Both live on the same chain (Ethereum), so outputs are directly comparable.
 */
export interface StockVenue {
  venue: 'xstock' | 'ondo'
  symbol: string
  ticker: string
  name: string
  contract: string
  decimals: number
  chain: string
}

/** Normalize a ticker for cross-venue matching (BRK-B / BRK.B → BRKB). */
function tickerKey(ticker: string): string {
  return ticker.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** xStock symbol → US ticker (NVDAx → NVDA); null if not an xStock. */
function xstockTicker(symbol: string): string | null {
  if (!XSTOCK_SYMBOLS.has(symbol)) return null
  return symbol.replace(/x$/i, '').replace(/\./g, '-')
}

const XSTOCK_VENUES: StockVenue[] = STOCKS
  .filter(s => s.sector === 'xStocks')
  .map(s => ({
    venue: 'xstock' as const,
    symbol: s.symbol,
    ticker: xstockTicker(s.symbol) ?? s.symbol,
    name: s.name,
    contract: s.contract.toLowerCase(),
    decimals: 18,
    chain: s.chain,
  }))

const ONDO_VENUES: StockVenue[] = ONDO_STOCKS.map(o => ({
  venue: 'ondo' as const,
  symbol: o.symbol,
  ticker: o.ticker,
  name: o.name,
  contract: o.contract.toLowerCase(),
  decimals: o.decimals,
  chain: ONDO_STOCK_CHAIN,
}))

const ALL_VENUES: StockVenue[] = [...XSTOCK_VENUES, ...ONDO_VENUES]

const VENUE_BY_CONTRACT = new Map<string, StockVenue>(
  ALL_VENUES.map(v => [v.contract, v]),
)

const VENUES_BY_TICKER_KEY = new Map<string, StockVenue[]>()
for (const v of ALL_VENUES) {
  const key = tickerKey(v.ticker)
  const list = VENUES_BY_TICKER_KEY.get(key)
  if (list) list.push(v)
  else VENUES_BY_TICKER_KEY.set(key, [v])
}

export function venueForContract(contract: string | null | undefined): StockVenue | null {
  if (!contract) return null
  return VENUE_BY_CONTRACT.get(contract.toLowerCase()) ?? null
}

/** True for both xStock and Ondo tokenized-stock contracts. */
export function isTokenizedStockContract(contract: string | null | undefined): boolean {
  return venueForContract(contract) != null
}

/**
 * All tradable venues for the same underlying stock as `contract`, restricted to `chain`.
 * Returns the contract's own venue first, then alternates (e.g. xStock + Ondo).
 */
export function alternateVenuesForContract(contract: string, chain: string): StockVenue[] {
  const self = venueForContract(contract)
  if (!self) return []
  const peers = VENUES_BY_TICKER_KEY.get(tickerKey(self.ticker)) ?? [self]
  const onChain = peers.filter(v => v.chain === chain)
  return [
    self,
    ...onChain.filter(v => v.contract !== self.contract),
  ]
}

/** All Ondo tokenized-stock contracts on `chain` — treated as first-class assets alongside xStocks. */
export function ondoContractsForChain(chain: string): string[] {
  return ONDO_VENUES
    .filter(v => v.chain === chain)
    .map(v => v.contract)
}

/**
 * Canonical display symbol for a tokenized-stock contract's ticker: prefer the xStock symbol
 * (so existing logos/labels/Stock cards resolve), else fall back to the venue's own symbol.
 */
export function canonicalSymbolForContract(contract: string): string | null {
  const self = venueForContract(contract)
  if (!self) return null
  const peers = VENUES_BY_TICKER_KEY.get(tickerKey(self.ticker)) ?? [self]
  const xstock = peers.find(v => v.venue === 'xstock')
  return xstock?.symbol ?? self.ticker
}
