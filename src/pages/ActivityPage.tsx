import { useState, useEffect, useCallback } from 'react'
import { fetchActivity, formatUsd, formatBalance } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { useAppConfig } from '../contexts/ConfigContext'
import { getEvmAddress } from '../lib/wallets'
import { chainLabel, explorerTxUrl } from '../lib/chains'
import AssetIcon from '../components/AssetIcon'
import { DEPOSIT_REFRESH_EVENT } from '../lib/depositEvents'
import { getAuditMessages, type AuditMessage } from '../lib/agentApi'
import type { ActivityEvent, ActivityType } from '../types'

const TYPE_META: Record<ActivityType, { label: string; icon: string; tone: string }> = {
  buy:        { label: 'Buy',        icon: '↓', tone: 'text-gain bg-gain/10' },
  sell:       { label: 'Sell',       icon: '↑', tone: 'text-loss bg-loss/10' },
  commission: { label: 'Commission', icon: '%', tone: 'text-ink-secondary bg-surface-muted' },
  deposit:    { label: 'Deposit',    icon: '+', tone: 'text-gain bg-gain/10' },
  withdraw:   { label: 'Withdraw',   icon: '−', tone: 'text-loss bg-loss/10' },
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diff = Date.now() - then
  const mins = Math.round(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.round(hrs / 24)
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString()
}

function ActivityRow({ event }: { event: ActivityEvent }) {
  const meta = TYPE_META[event.type] ?? TYPE_META.buy
  const usd = event.usdValue ? formatUsd(parseFloat(event.usdValue)) : null
  const qty = event.amount ? formatBalance(event.amount, 6) : null

  const primary = (() => {
    switch (event.type) {
      case 'buy': return `Bought ${event.symbol ?? 'asset'}`
      case 'sell': return `Sold ${event.symbol ?? 'asset'}`
      case 'commission': return 'Brokerage commission'
      case 'deposit': return `Deposited ${event.symbol ?? ''}`.trim()
      case 'withdraw': return `Withdrew ${event.symbol ?? ''}`.trim()
      default: return event.type
    }
  })()

  const secondary = (() => {
    if (event.type === 'buy') return usd ? `${usd} spent` : null
    if (event.type === 'sell') return qty ? `${qty} ${event.symbol ?? ''} sold` : null
    if (event.type === 'commission') return usd ? `${usd} fee` : null
    return qty ? `${qty} ${event.symbol ?? ''}` : usd
  })()

  return (
    <div className="flex items-center gap-3 px-4 py-3 border-b border-hairline last:border-0">
      <span className={`shrink-0 w-9 h-9 rounded-full grid place-items-center text-sm font-semibold ${meta.tone}`}>
        {event.symbol && event.type !== 'commission'
          ? <AssetIcon symbol={event.symbol} size={36} variant="transparent" />
          : meta.icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-ink-primary text-sm font-medium truncate">{primary}</p>
        <p className="text-ink-muted text-xs mt-0.5 flex items-center gap-1.5 flex-wrap">
          <span>{chainLabel(event.chain)}</span>
          <span>·</span>
          <span>{relativeTime(event.createdAt)}</span>
          {event.status === 'pending' && <span className="text-warning">· pending</span>}
          {event.status === 'failed' && <span className="text-loss">· failed</span>}
        </p>
      </div>
      <div className="text-right shrink-0">
        {secondary && <p className="text-ink-secondary text-sm">{secondary}</p>}
        {event.txHash && event.txHash.startsWith('0x') && (
          <a
            href={explorerTxUrl(event.chain, event.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary text-[11px] font-mono hover:underline"
          >
            {event.txHash.slice(0, 8)}…
          </a>
        )}
      </div>
    </div>
  )
}

function AgentRow({ m }: { m: AuditMessage }) {
  const p = m.payload ?? {}
  const iso = p.ts ? new Date(p.ts).toISOString() : new Date(parseFloat(m.consensusTimestamp) * 1000).toISOString()
  const title = p.tool ? p.tool.replace(/_/g, ' ') : (p.action ?? 'agent action')
  const src = p.source === 'mcp' ? 'External agent (MCP)' : p.source === 'local-llm' ? 'In-browser agent' : (p.source ?? 'agent')
  return (
    <div className="flex items-center gap-3 px-4 py-3 border-b border-hairline last:border-0">
      <span className={`shrink-0 w-9 h-9 rounded-full grid place-items-center text-sm font-semibold ${p.ok === false ? 'text-loss bg-loss/10' : 'text-primary bg-primary/10'}`}>
        {p.ok === false ? '!' : '⚡'}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-ink-primary text-sm font-medium truncate capitalize">{title}</p>
        <p className="text-ink-muted text-xs mt-0.5 flex items-center gap-1.5 flex-wrap">
          <span>{src}</span>
          <span>·</span>
          <span>{relativeTime(iso)}</span>
          <span>·</span>
          <span>HCS #{m.sequenceNumber}</span>
          {p.ok === false && <span className="text-loss">· failed</span>}
        </p>
      </div>
      <a
        href={m.hashscan}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary text-[11px] shrink-0 hover:underline whitespace-nowrap"
      >
        HashScan ↗
      </a>
    </div>
  )
}

export default function ActivityPage() {
  const { wallets } = useAuth()
  const { activeChain } = useAppConfig()
  const evmAddress = getEvmAddress(wallets)
  const [tab, setTab] = useState<'human' | 'agent'>(() => {
    if (sessionStorage.getItem('activityTab') === 'agent') {
      sessionStorage.removeItem('activityTab')
      return 'agent'
    }
    return 'human'
  })
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [agentMsgs, setAgentMsgs] = useState<AuditMessage[]>([])
  const [agentLoading, setAgentLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!evmAddress) { setLoading(false); return }
    setError('')
    try {
      const data = await fetchActivity(evmAddress, activeChain)
      setEvents(data.events)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load activity')
    } finally {
      setLoading(false)
    }
  }, [evmAddress, activeChain])

  const loadAgent = useCallback(async () => {
    setAgentLoading(true)
    try {
      const data = await getAuditMessages()
      setAgentMsgs(data.messages)
    } catch { setAgentMsgs([]) } finally { setAgentLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => { if (tab === 'agent') void loadAgent() }, [tab, loadAgent])

  useEffect(() => {
    const onRefresh = () => { void load() }
    window.addEventListener(DEPOSIT_REFRESH_EVENT, onRefresh)
    return () => window.removeEventListener(DEPOSIT_REFRESH_EVENT, onRefresh)
  }, [load])

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold font-display text-ink-primary">Activity</h1>
          <p className="text-ink-muted text-sm mt-1">{tab === 'human' ? 'Your trades, transfers, and fees.' : 'Agent actions, notarized on Hedera HCS.'}</p>
        </div>
        <button
          type="button"
          onClick={() => { if (tab === 'human') { setLoading(true); void load() } else void loadAgent() }}
          className="btn-ghost border border-hairline text-sm shrink-0"
        >
          Refresh
        </button>
      </div>

      {/* Human vs Agent toggle */}
      <div className="inline-flex rounded-xl border border-hairline p-0.5 bg-surface-raised">
        {(['human', 'agent'] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition ${tab === t ? 'bg-primary text-primary-foreground' : 'text-ink-muted hover:text-ink-primary'}`}
          >
            {t === 'human' ? 'Human' : 'Agent'}
          </button>
        ))}
      </div>

      {error && tab === 'human' && <p className="text-loss text-sm">{error}</p>}

      {tab === 'human' ? (
        <div className="card overflow-hidden">
          {loading ? (
            <div className="px-4 py-10 text-center text-ink-muted text-sm">Loading activity…</div>
          ) : events.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-ink-secondary font-medium">No activity yet</p>
              <p className="text-ink-muted text-sm mt-1">Your buys, sells, and transfers will show up here.</p>
            </div>
          ) : (
            events.map((e, i) => <ActivityRow key={`${e.txHash ?? e.id}-${e.type}-${i}`} event={e} />)
          )}
        </div>
      ) : (
        <div className="card overflow-hidden">
          {agentLoading ? (
            <div className="px-4 py-10 text-center text-ink-muted text-sm">Loading agent log…</div>
          ) : agentMsgs.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-ink-secondary font-medium">No agent actions yet</p>
              <p className="text-ink-muted text-sm mt-1">Every agent tool call is notarized to Hedera HCS and shows up here.</p>
            </div>
          ) : (
            agentMsgs.map(m => <AgentRow key={m.sequenceNumber} m={m} />)
          )}
        </div>
      )}
    </div>
  )
}
