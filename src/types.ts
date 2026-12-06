export interface Stock {
  symbol: string
  name: string
  contract: string
  chain: string
  sector: string
  isNative?: boolean
  /** Underlying US ticker when symbol is a tokenized stock. */
  ticker?: string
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
  /** shares for xStocks, tokens otherwise */
  balanceUnit?: 'shares' | 'tokens'
  /** On-chain ERC-20 units for Ethereum xStocks (before share conversion). */
  onChainTokenBalance?: string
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
  updatedAt?: string | null
}

export type Page = 'wallet' | 'markets' | 'watchlist' | 'stock' | 'admin' | 'activity' | 'agent'

export type ActivityType = 'buy' | 'sell' | 'commission' | 'deposit' | 'withdraw'
export type ActivityStatus = 'pending' | 'confirmed' | 'failed'

export interface ActivityEvent {
  id: number
  walletAddress: string
  userId: string | null
  chain: string
  type: ActivityType
  status: ActivityStatus
  symbol: string | null
  tokenContract: string | null
  amount: string | null
  usdValue: string | null
  txHash: string | null
  meta: Record<string, unknown> | null
  createdAt: string
}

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
  bridgeSourceTx?: string | null
  actionType: 'bridge' | 'swap'
  status: 'pending' | 'quoted' | 'ready' | 'bridging' | 'completed' | 'failed'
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

export interface StockNewsItem {
  title: string
  publisher: string
  link: string
  publishedAt: string | null
}

export interface StockDetail {
  symbol: string
  ticker: string
  name: string
  sector: string | null
  industry: string | null
  website: string | null
  summary: string | null
  employees: number | null
  news: StockNewsItem[]
}

export interface SwapQuoteResponse {
  provider?: 'tatum' | 'lifi' | 'uniswap' | 'pancakeswap' | 'kyber' | 'sushiswap' | 'openocean' | 'paraswap' | 'zerox' | 'jupiter'
  fromAmount: string
  toAmount: string
  toAmountHuman?: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt?: number | null
  executionModel?: string | null
  mevProtected?: boolean
  transactionRequest: {
    to: string
    data: string
    value: string
    gasLimit?: string
    chainId?: number
  } | null
  solanaTransaction?: string | null
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  tokenContract?: string | null
  tokenDecimals?: number | null
  venue?: 'xstock' | 'ondo' | null
  /** Sell split across xStock + Ondo — execute runs sequential background txs. */
  multiVenue?: boolean
  legs?: number
}

export interface SwapExecuteResponse {
  transactionHash: string
}

export interface SwapExecuteStartResponse {
  jobId: string
  status: 'pending'
}

export interface BridgeQuoteResponse {
  sourceChain: string
  destChain: string
  fromSymbol: string
  toSymbol: string
  fromAmount: string
  fromAmountRaw: string
  toAmount: string | null
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  transactionRequest: SwapQuoteResponse['transactionRequest']
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  bridgeUrl?: string | null
}

export interface SwapJobResponse {
  jobId: string
  status: 'pending' | 'done' | 'failed'
  transactionHash: string | null
  error: string | null
}
