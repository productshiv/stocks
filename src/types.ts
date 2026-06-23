export interface Stock {
  symbol: string
  name: string
  contract: string
  chain: string
  sector: string
  isNative?: boolean
  price: number | null
  error: string | null
}

export interface PortfolioItem {
  chain: string
  tokenAddress?: string
  balance: string
  symbol?: string
  name?: string
  decimals?: number
  logo?: string
  priceUsd: number | null
  valueUsd: number | null
  // Tatum may return additional fields
  [key: string]: unknown
}

export interface PortfolioResponse {
  portfolio: PortfolioItem[]
  totalUsd: number
  chain: string
  addresses: string
}

export interface StocksResponse {
  stocks: Stock[]
}

export type Page = 'wallet' | 'markets'
