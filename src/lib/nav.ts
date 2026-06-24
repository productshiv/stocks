import type { Page } from '../types'

export type NavKey =
  | 'home'
  | 'watchlist'
  | 'portfolio'
  | 'activity'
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
  activity: null,
  stocks: 'markets',
  etfs: null,
  indices: null,
  commodities: null,
  crypto: 'markets',
}

export function pageForNav(nav: NavKey): Page {
  return NAV_TO_PAGE[nav] ?? 'markets'
}
