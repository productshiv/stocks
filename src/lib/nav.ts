import type { Page } from '../types'
import type { AssetCategory } from './assetCategories'

export type NavKey =
  | 'home'
  | 'watchlist'
  | 'portfolio'
  | 'activity'
  | 'agent'
  | 'admin'
  | 'stocks'
  | 'etfs'
  | 'indices'
  | 'commodities'
  | 'crypto'

// null = feature placeholder (shown but not yet navigable)
export const NAV_TO_PAGE: Record<NavKey, Page | null> = {
  home: 'markets',
  watchlist: 'watchlist',
  portfolio: 'wallet',
  activity: 'activity',
  agent: 'agent',
  admin: 'admin',
  stocks: 'markets',
  etfs: 'markets',
  indices: 'markets',
  commodities: null,
  crypto: 'markets',
}

export function pageForNav(nav: NavKey): Page {
  return NAV_TO_PAGE[nav] ?? 'markets'
}

export function marketCategoryForNav(nav: NavKey): AssetCategory | 'all' {
  switch (nav) {
    case 'stocks': return 'stock'
    case 'crypto': return 'crypto'
    case 'etfs': return 'etf'
    case 'indices': return 'index'
    default: return 'all'
  }
}

export function marketsPageTitle(nav: NavKey): string {
  switch (nav) {
    case 'stocks': return 'Stocks'
    case 'crypto': return 'Crypto'
    case 'etfs': return 'ETFs'
    case 'indices': return 'Indices'
    default: return 'Markets'
  }
}
