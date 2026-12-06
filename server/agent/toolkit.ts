// Agent toolkit — the capabilities an agent (external via MCP, or the in-browser
// local LLM) can use. Every function calls the app's OWN REST API over localhost,
// so all existing logic (commission, venue selection, quote jobs) is reused with
// zero duplication. Execution stays self-custodial: these tools READ and PROPOSE;
// signing happens only on the user's device (browser) or via explicitly guarded
// flows — the server never holds the user's key.
import { getActiveChain } from '../appSettings.js'
import { resolveEns, getAgentIdentity } from '../integrations/ens.js'
import { runHederaDefiAgent, type HederaSignal } from '../integrations/hedera.js'
import { getOrCreateUserHederaWallet, hederaOperatorConfigured } from '../integrations/hederaWallet.js'
import { getSubAgentProfile } from './profiles.js'

const BASE = `http://127.0.0.1:${Number(process.env.PORT ?? 4000)}`

/** Guardrail: largest single trade an agent may propose, in USD. */
export function maxTradeUsd(): number {
  const v = Number(process.env.AGENT_MAX_TRADE_USD ?? 2000)
  return Number.isFinite(v) && v > 0 ? v : 2000
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  })
  const text = await res.text()
  const body = text ? JSON.parse(text) : {}
  if (!res.ok) throw new Error(body?.error || `${path} failed (${res.status})`)
  return body as T
}

export interface MarketRow {
  symbol: string
  name: string
  contract: string
  chain: string
  sector: string
  price: number | null
  change24h: number | null
}

export async function listMarkets(limit = 40): Promise<MarketRow[]> {
  const { stocks } = await api<{ stocks: MarketRow[] }>('/api/stocks')
  return stocks.slice(0, limit)
}

export async function findAsset(symbol: string): Promise<MarketRow | null> {
  const { stocks } = await api<{ stocks: MarketRow[] }>('/api/stocks')
  const q = symbol.trim().toLowerCase()
  return (
    stocks.find(s => s.symbol.toLowerCase() === q)
    ?? stocks.find(s => s.symbol.toLowerCase().replace(/x$/, '') === q.replace(/x$/, ''))
    ?? stocks.find(s => s.name.toLowerCase().includes(q))
    ?? null
  )
}

export interface ActiveWallet {
  clientId: string | null
  evmAddress?: string
  solanaAddress?: string
}

export async function getActiveWallet(userId: string): Promise<ActiveWallet> {
  return api<ActiveWallet>(`/api/wallet/active?userId=${encodeURIComponent(userId)}`)
}

export async function getPortfolio(userId: string): Promise<{
  wallet: string | null
  totalUsd: number
  holdings: { symbol: string; balance: string; valueUsd: number | null; chain?: string }[]
}> {
  const wallet = await getActiveWallet(userId)
  const addr = wallet.evmAddress
  if (!addr) {
    return { wallet: null, totalUsd: 0, holdings: [] }
  }
  // Query across all supported chains so funds/USDC on any chain are included —
  // not just the currently active one (the single-chain view misses the rest).
  try {
    const { portfolio, totalUsd } = await api<{
      portfolio: { symbol?: string; balance: string; valueUsd: number | null; chain?: string }[]
      totalUsd: number
    }>(`/api/portfolio/all-chains?addresses=${encodeURIComponent(addr)}`)
    return {
      wallet: addr,
      totalUsd,
      holdings: portfolio.map(p => ({ symbol: p.symbol ?? '?', balance: p.balance, valueUsd: p.valueUsd, chain: p.chain })),
    }
  } catch {
    // Fall back to the active chain if the multi-chain aggregate fails.
    const chain = getActiveChain()
    const { portfolio, totalUsd } = await api<{
      portfolio: { symbol?: string; balance: string; valueUsd: number | null }[]
      totalUsd: number
    }>(`/api/portfolio?addresses=${encodeURIComponent(addr)}&chain=${chain}`)
    return {
      wallet: addr,
      totalUsd,
      holdings: portfolio.map(p => ({ symbol: p.symbol ?? '?', balance: p.balance, valueUsd: p.valueUsd })),
    }
  }
}

async function pollQuoteJob(jobId: string): Promise<Record<string, unknown>> {
  for (let i = 0; i < 20; i++) {
    const r = await api<{ status: string; quote?: Record<string, unknown>; error?: string }>(
      `/api/swap/quote/jobs/${jobId}`,
    )
    if (r.status === 'done' && r.quote) return r.quote
    if (r.status === 'failed') throw new Error(r.error || 'Quote failed')
    await new Promise(res => setTimeout(res, 900))
  }
  throw new Error('Quote timed out')
}

export interface QuoteResult {
  symbol: string
  side: 'buy' | 'sell'
  chain: string
  contract: string
  fromAmount: string
  toAmount: string
  toAmountHuman?: string
  toAmountUsd?: string | null
  provider?: string
  tool?: string | null
}

/** Get a live swap quote for an asset by symbol. */
export async function getQuote(opts: {
  userId: string
  symbol: string
  side: 'buy' | 'sell'
  amount: string
}): Promise<QuoteResult> {
  const asset = await findAsset(opts.symbol)
  if (!asset) throw new Error(`Unknown asset "${opts.symbol}"`)
  const wallet = await getActiveWallet(opts.userId)
  if (!wallet.evmAddress) throw new Error('No active wallet for this user yet')
  const start = await api<{ jobId?: string } & Record<string, unknown>>('/api/swap/quote', {
    method: 'POST',
    body: JSON.stringify({
      side: opts.side,
      chain: asset.chain,
      tokenContract: asset.contract,
      amount: opts.amount,
      walletAddress: wallet.evmAddress,
    }),
  })
  const quote = start.jobId ? await pollQuoteJob(start.jobId) : start
  return {
    symbol: asset.symbol,
    side: opts.side,
    chain: asset.chain,
    contract: asset.contract,
    fromAmount: String(quote.fromAmount ?? opts.amount),
    toAmount: String(quote.toAmount ?? ''),
    toAmountHuman: quote.toAmountHuman ? String(quote.toAmountHuman) : undefined,
    toAmountUsd: quote.toAmountUsd != null ? String(quote.toAmountUsd) : null,
    provider: quote.provider ? String(quote.provider) : undefined,
    tool: quote.tool != null ? String(quote.tool) : null,
  }
}

export interface TradeProposal {
  approved: boolean
  reason: string
  guardrail: { maxTradeUsd: number; requestedUsd: number }
  quote: QuoteResult
  note: string
}

/**
 * Propose a trade: fetch a live quote and evaluate it against guardrails. Does NOT
 * sign or submit — execution is confirmed by the user in-app (or by the on-device
 * local agent). This is the self-custodial boundary.
 */
export async function proposeTrade(opts: {
  userId: string
  symbol: string
  side: 'buy' | 'sell'
  amount: string
}): Promise<TradeProposal> {
  const quote = await getQuote(opts)
  const requestedUsd = opts.side === 'buy'
    ? Number(opts.amount)
    : Number(quote.toAmountUsd ?? 0)
  const cap = maxTradeUsd()
  const approved = Number.isFinite(requestedUsd) && requestedUsd <= cap
  return {
    approved,
    reason: approved
      ? `Within the $${cap} per-trade guardrail.`
      : `Blocked: $${requestedUsd} exceeds the $${cap} per-trade guardrail. Raise AGENT_MAX_TRADE_USD or split the order.`,
    guardrail: { maxTradeUsd: cap, requestedUsd },
    quote,
    note: 'Proposal only. Signing happens on the user\'s device — the server never holds the key.',
  }
}

export async function ensResolve(query: string) {
  return resolveEns(query)
}

export async function agentIdentity() {
  return getAgentIdentity()
}

/** Run the Hedera DeFi agent against a symbol's live signal — on the USER's own
 * Hedera account when provisioning is configured, else the shared env operator. */
export async function hederaDefiAgent(userId: string, symbol: string): Promise<unknown> {
  const asset = await findAsset(symbol)
  const signal: HederaSignal = {
    symbol: asset?.symbol ?? symbol,
    price: asset?.price ?? null,
    change24h: asset?.change24h ?? null,
  }
  // The agent trades to the user's own sub-agent skill profile (Fleet), so the
  // decision is shaped by the skills they chose — and that's what gets audited.
  const skills = getSubAgentProfile(userId)?.skills ?? []
  if (hederaOperatorConfigured()) {
    try {
      const w = await getOrCreateUserHederaWallet(userId)
      return await runHederaDefiAgent(signal, { ctx: { accountId: w.accountId, evmAddress: w.evmAddress, privateKey: w.privateKey }, skills })
    } catch (err) {
      // Provisioning failed — fall back to the env operator path with a note.
      const result = await runHederaDefiAgent(signal, { skills })
      return { ...(result as object), walletNote: err instanceof Error ? err.message : 'wallet provisioning failed' }
    }
  }
  return runHederaDefiAgent(signal, { skills })
}
