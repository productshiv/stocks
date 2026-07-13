import type { PortfolioResponse, StocksResponse, NotificationsResponse, AppNotification, AllChainsPortfolioResponse, DepositActionsResponse, StockDetail, SwapQuoteResponse, SwapExecuteResponse, SwapExecuteStartResponse, SwapJobResponse, BridgeQuoteResponse, ActivityEvent } from '../types'

async function apiFetch<T>(path: string): Promise<T> {
  const res = await fetch(path)
  return readJsonResponse<T>(res, path)
}

export async function readJsonResponse<T>(res: Response, path = 'API'): Promise<T> {
  const text = await res.text()
  const trimmed = text.trim()
  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    if (res.status === 502 || res.status === 504) {
      const isQuote = path.includes('/swap/quote') || path.toLowerCase().includes('swap quote')
      const isExecute = path.includes('/swap/execute') || path.includes('/swap/job')
      const isExport = path.includes('/wallet/export')
      const hint = isQuote
        ? 'getting a price took too long — try again'
        : isExecute
          ? 'completing your order can take up to a minute — try again'
          : isExport
            ? 'export can take up to a minute — wait for deploy to finish, then try again'
            : 'try again'
      throw new Error(`${path} timed out (${res.status}) — ${hint}`)
    }
    throw new Error(
      `${path} returned HTML instead of JSON (${res.status}) — check that the API server is running`,
    )
  }
  let data: { error?: string }
  try {
    data = JSON.parse(text) as { error?: string }
  } catch {
    throw new Error(
      trimmed
        ? `${path} invalid JSON (${res.status}): ${trimmed.slice(0, 160)}`
        : `${path} empty response (${res.status})`,
    )
  }
  if (!res.ok) throw new Error(data?.error ?? `API error ${res.status}`)
  return data as T
}

export async function fetchStocks(): Promise<StocksResponse> {
  return apiFetch<StocksResponse>('/api/stocks')
}

export async function fetchPortfolio(addresses: string, chain = 'ethereum-mainnet'): Promise<PortfolioResponse> {
  return apiFetch<PortfolioResponse>(
    `/api/portfolio?addresses=${encodeURIComponent(addresses)}&chain=${encodeURIComponent(chain)}`
  )
}

export async function checkHealth(): Promise<{ ok: boolean; apiKeySet: boolean }> {
  return apiFetch('/api/health')
}

export async function fetchActivity(address: string, chain = 'ethereum-mainnet'): Promise<{ events: ActivityEvent[] }> {
  return apiFetch<{ events: ActivityEvent[] }>(
    `/api/activity?address=${encodeURIComponent(address)}&chain=${encodeURIComponent(chain)}`,
  )
}

export interface ChartResponse {
  symbol: string
  sector: string
  closes: number[]
  sparkline: number[]
  change24h: number | null
}

const chartInflight = new Map<string, Promise<ChartResponse>>()

export async function fetchChart(symbol: string, sector: string, candles = 30): Promise<ChartResponse> {
  const key = `${symbol}|${sector}|${candles}`
  const inflight = chartInflight.get(key)
  if (inflight) return inflight
  const params = new URLSearchParams({ symbol, sector, candles: String(candles) })
  const promise = apiFetch<ChartResponse>(`/api/chart?${params}`).finally(() => {
    chartInflight.delete(key)
  })
  chartInflight.set(key, promise)
  return promise
}

export async function fetchPortfolioAllChains(addresses: string): Promise<AllChainsPortfolioResponse> {
  return apiFetch<AllChainsPortfolioResponse>(
    `/api/portfolio/all-chains?addresses=${encodeURIComponent(addresses)}`,
  )
}

export async function subscribeDepositAlerts(
  address: string,
  solanaAddress?: string,
  chain?: string,
): Promise<{
  ok: boolean
  subscribed: boolean
  webhookUrl: string
  chains?: string[]
}> {
  const res = await fetch('/api/notifications/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      ...(solanaAddress ? { solanaAddress } : {}),
      ...(chain ? { chain } : {}),
    }),
  })
  const data = await res.json() as { error?: string; ok?: boolean; subscribed?: boolean; webhookUrl?: string; chains?: string[] }
  if (!res.ok) throw new Error(data?.error ?? `Subscribe failed (${res.status})`)
  return { ok: true, subscribed: Boolean(data.subscribed), webhookUrl: data.webhookUrl ?? '', chains: data.chains }
}

export async function fetchNotifications(
  address: string,
  solanaAddress?: string,
  since?: string,
): Promise<NotificationsResponse> {
  const params = new URLSearchParams({ address })
  if (solanaAddress) params.set('solanaAddress', solanaAddress)
  if (since) params.set('since', since)
  return apiFetch<NotificationsResponse>(`/api/notifications?${params}`)
}

export async function markNotificationsRead(
  address: string,
  ids?: string[],
  solanaAddress?: string,
): Promise<void> {
  const res = await fetch('/api/notifications/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, ids, ...(solanaAddress ? { solanaAddress } : {}) }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({})) as { error?: string }
    throw new Error(data?.error ?? 'Failed to mark read')
  }
}

export async function fetchDepositActions(
  address: string,
  scope: 'trade' | 'all' = 'trade',
): Promise<DepositActionsResponse> {
  const params = new URLSearchParams({ address })
  if (scope === 'all') params.set('scope', 'all')
  return apiFetch<DepositActionsResponse>(`/api/deposits/actions?${params}`)
}

export async function checkBridgeProgress(
  address: string,
  amount: string,
  opts?: { destChain?: string; sourceChain?: string },
): Promise<{ complete: boolean; destUsdcBalance: number }> {
  const params = new URLSearchParams({ address, amount })
  if (opts?.destChain) params.set('destChain', opts.destChain)
  if (opts?.sourceChain) params.set('sourceChain', opts.sourceChain)
  return apiFetch(`/api/bridge/progress?${params}`)
}

export type { AppNotification }

export interface WatchlistResponse {
  symbols: string[]
}

function watchlistHeaders(userId: string): HeadersInit {
  return { 'Content-Type': 'application/json', 'X-User-Id': userId }
}

export async function fetchWatchlist(userId: string): Promise<WatchlistResponse> {
  const res = await fetch('/api/watchlist', { headers: watchlistHeaders(userId) })
  const data = await res.json() as WatchlistResponse & { error?: string }
  if (!res.ok) throw new Error(data?.error ?? `Watchlist error ${res.status}`)
  return data
}

export async function addToWatchlist(userId: string, symbol: string): Promise<WatchlistResponse> {
  const res = await fetch('/api/watchlist', {
    method: 'POST',
    headers: watchlistHeaders(userId),
    body: JSON.stringify({ symbol }),
  })
  const data = await res.json() as WatchlistResponse & { error?: string }
  if (!res.ok) throw new Error(data?.error ?? `Add failed (${res.status})`)
  return data
}

export async function removeFromWatchlist(userId: string, symbol: string): Promise<WatchlistResponse> {
  const res = await fetch(`/api/watchlist/${encodeURIComponent(symbol)}`, {
    method: 'DELETE',
    headers: watchlistHeaders(userId),
  })
  const data = await res.json() as WatchlistResponse & { error?: string }
  if (!res.ok) throw new Error(data?.error ?? `Remove failed (${res.status})`)
  return data
}

export async function fetchStockDetail(symbol: string): Promise<StockDetail> {
  return apiFetch<StockDetail>(`/api/stock/${encodeURIComponent(symbol)}`)
}

export async function fetchMaxSell(opts: {
  chain: string
  tokenContract: string
  walletAddress: string
}): Promise<{
  amount: string
  heldAmount: string
  multiVenue: boolean
  legs: number
  message: string | null
  venues: Array<{
    venue: 'xstock' | 'ondo'
    label: string
    heldAmount: string
    sellableAmount: string
    status: 'ok' | 'too_small' | 'no_liquidity' | 'error'
    detail: string | null
  }>
}> {
  const res = await fetch('/api/swap/max-sell', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  return readJsonResponse(res, 'Max sell')
}

export async function fetchSwapQuote(opts: {
  side: 'buy' | 'sell'
  chain: string
  tokenContract: string
  amount: string
  walletAddress: string
}): Promise<SwapQuoteResponse> {
  const res = await fetch('/api/swap/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  const started = await readJsonResponse<SwapQuoteResponse | { jobId: string; status: 'pending' }>(
    res,
    'Swap quote',
  )

  // Sync path (Solana) returns the quote directly.
  if (!('jobId' in started)) return started

  // Async EVM path — poll until Coolify can't kill the long aggregator work.
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    await sleep(500)
    const statusRes = await fetch(`/api/swap/quote/jobs/${encodeURIComponent(started.jobId)}`)
    const job = await readJsonResponse<{
      jobId: string
      status: 'pending' | 'done' | 'failed'
      quote?: SwapQuoteResponse
      error?: string | null
    }>(statusRes, 'Swap quote')
    if (job.status === 'done' && job.quote) return job.quote
    if (job.status === 'failed') throw new Error(job.error ?? 'Could not get a price')
  }
  throw new Error('Getting a price took too long — try again')
}

export async function warmWalletSession(clientId: string): Promise<void> {
  const res = await fetch('/api/wallet/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId }),
  })
  await readJsonResponse<{ ok: boolean }>(res, 'Wallet session')
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function executeSwap(opts: {
  clientId: string
  share: string
  chain: string
  walletAddress: string
  transactionRequest?: SwapQuoteResponse['transactionRequest']
  solanaTransaction?: string | null
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  side?: 'buy' | 'sell'
  tokenContract?: string
  amount?: string
  quoteProvider?: SwapQuoteResponse['provider']
  onProgress?: (status: SwapJobResponse['status']) => void
}): Promise<SwapExecuteResponse> {
  const res = await fetch('/api/swap/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  const started = await readJsonResponse<SwapExecuteStartResponse | SwapExecuteResponse>(res, 'Swap execute')

  if ('transactionHash' in started && started.transactionHash) {
    return { transactionHash: started.transactionHash }
  }

  const { jobId } = started as SwapExecuteStartResponse
  return pollSignJob(jobId, opts.onProgress)
}

async function pollSignJob(
  jobId: string,
  onProgress?: (status: SwapJobResponse['status']) => void,
  timeoutMs = 180_000,
  escapeHatch?: () => Promise<{ transactionHash: string } | null>,
): Promise<{ transactionHash: string }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await sleep(2_000)

    if (escapeHatch) {
      const escaped = await escapeHatch().catch(() => null)
      if (escaped) return escaped
    }

    const statusRes = await fetch(`/api/swap/jobs/${encodeURIComponent(jobId)}`)
    const job = await readJsonResponse<SwapJobResponse>(statusRes, 'Job status')
    onProgress?.(job.status)

    if (job.status === 'done' && job.transactionHash) {
      return { transactionHash: job.transactionHash }
    }
    if (job.status === 'failed') {
      if (escapeHatch) {
        const escaped = await escapeHatch().catch(() => null)
        if (escaped) return escaped
      }
      throw new Error(job.error ?? 'Transaction failed')
    }
  }

  if (escapeHatch) {
    const escaped = await escapeHatch().catch(() => null)
    if (escaped) return escaped
  }

  throw new Error('Transaction is still processing — check your wallet explorer or try again')
}

export async function fetchBridgeQuote(opts: {
  sourceChain: string
  symbol: string
  amount: string
  amountRaw?: string | null
  walletAddress: string
  actionId?: number
  destChain?: string | null
}): Promise<BridgeQuoteResponse> {
  const res = await fetch('/api/bridge/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  return readJsonResponse<BridgeQuoteResponse>(res, 'Bridge quote')
}

export async function executeBridge(opts: {
  clientId: string
  share: string
  sourceChain: string
  walletAddress: string
  amount?: string
  transactionRequest: NonNullable<BridgeQuoteResponse['transactionRequest']>
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  actionId?: number
  onProgress?: (status: SwapJobResponse['status']) => void
}): Promise<SwapExecuteResponse> {
  const res = await fetch('/api/bridge/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  const started = await readJsonResponse<SwapExecuteStartResponse | SwapExecuteResponse>(res, 'Bridge execute')

  if ('transactionHash' in started && started.transactionHash) {
    return { transactionHash: started.transactionHash }
  }

  const { jobId } = started as SwapExecuteStartResponse
  const escapeHatch = opts.walletAddress
    ? async () => {
        const progress = await checkBridgeProgress(opts.walletAddress, opts.amount ?? '0')
        if (!progress.complete) return null
        const statusRes = await fetch(`/api/swap/jobs/${encodeURIComponent(jobId)}`)
        const job = await readJsonResponse<SwapJobResponse>(statusRes, 'Job status')
        return { transactionHash: job.transactionHash ?? '0x' }
      }
    : undefined
  return pollSignJob(jobId, opts.onProgress, 120_000, escapeHatch)
}

export async function executeWithdraw(opts: {
  clientId: string
  share: string
  chain: string
  token: string
  amount: string
  toAddress: string
  walletAddress: string
}): Promise<{ transactionHash: string }> {
  const res = await fetch('/api/wallet/withdraw', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  const started = await readJsonResponse<SwapExecuteStartResponse | { transactionHash: string }>(res, 'Withdraw')

  if ('transactionHash' in started && started.transactionHash) {
    return { transactionHash: started.transactionHash }
  }

  const { jobId } = started as SwapExecuteStartResponse
  return pollSignJob(jobId, undefined, 120_000)
}

// Legacy external Uniswap links (prefer in-app SwapModal)
export function uniswapBuyUrl(contractAddress: string, chain: string): string {
  const chainIds: Record<string, number> = {
    'ethereum-mainnet': 1,
    'base-mainnet': 8453,
    'polygon-mainnet': 137,
    'arb-one-mainnet': 42161,
    'monad-mainnet': 143,
    'bsc-mainnet': 56,
    'optimism-mainnet': 10,
  }
  const chainId = chainIds[chain] ?? 1
  return `https://app.uniswap.org/swap?outputCurrency=${contractAddress}&chain=${chainId}`
}

export function uniswapSellUrl(contractAddress: string, chain: string): string {
  const chainIds: Record<string, number> = {
    'ethereum-mainnet': 1,
    'base-mainnet': 8453,
    'polygon-mainnet': 137,
    'arb-one-mainnet': 42161,
    'monad-mainnet': 143,
    'bsc-mainnet': 56,
    'optimism-mainnet': 10,
  }
  const chainId = chainIds[chain] ?? 1
  return `https://app.uniswap.org/swap?inputCurrency=${contractAddress}&chain=${chainId}`
}

export function formatUsd(value: number | null, compact = false): string {
  if (value === null || isNaN(value)) return '—'
  if (compact && Math.abs(value) >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`
  }
  if (compact && Math.abs(value) >= 1_000) {
    return `$${(value / 1_000).toFixed(2)}K`
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: value < 1 ? 4 : 2,
    maximumFractionDigits: value < 1 ? 6 : 2,
  }).format(value)
}

export function formatBalance(balance: string | number, decimals = 6): string {
  const n = parseFloat(String(balance))
  if (isNaN(n) || n === 0) return '0'
  if (n < 0.000001) return '<0.000001'
  if (n < 0.01) {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: Math.max(decimals, 6) })
  }
  return n.toLocaleString('en-US', { maximumFractionDigits: decimals })
}

export function shortAddress(address: string): string {
  if (!address || address.length < 10) return address
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
