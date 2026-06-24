export interface Stock {
  symbol: string
  name: string
  contract: string
  chain: string
  sector: string
  isNative?: boolean
  price: number | null
  change24h: number | null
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

export type Page = 'wallet' | 'markets' | 'watchlist'

export type NotificationKind = 'deposit' | 'withdrawal' | 'activity'

export interface AppNotification {
  id: string
  address: string
  kind: NotificationKind
  title: string
  message: string
  symbol: string
  amount: string
  txId: string | null
  chain: string
  read: boolean
  createdAt: string
}

export interface NotificationsResponse {
  notifications: AppNotification[]
  unreadCount: number
  subscribed: boolean
}

export interface DepositAction {
  id: number
  evmAddress: string
  sourceChain: string
  destChain: string
  symbol: string
  amount: string
  amountRaw: string | null
  txId: string | null
  actionType: 'bridge' | 'swap'
  status: 'pending' | 'quoted' | 'ready' | 'completed' | 'failed'
  bridgeUrl: string | null
  message: string | null
  createdAt: string
  updatedAt: string
}

export interface DepositActionsResponse {
  actions: DepositAction[]
}

export interface AllChainsPortfolioResponse {
  portfolio: PortfolioItem[]
  chains: string[]
  totalUsd: number
}
