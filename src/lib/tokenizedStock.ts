import type { Stock } from '../types'

/** Tokenized equities (Backed xStock, Ondo, future venues) — not crypto/stables. */
export function isTokenizedStock(stock: Pick<Stock, 'sector'>): boolean {
  return stock.sector === 'xStocks'
}
