import { useState } from 'react'
import AssetCard from '../components/AssetCard'
import TradeModal from '../components/TradeModal'
import { useStocks } from '../hooks/useStocks'
import { formatChange } from '../lib/assets'
import type { Stock } from '../types'

export default function StocksPage() {
  const { stocks, loading, error, lastRefresh, flashMap, reload } = useStocks()
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Stock | null>(null)

  const allStocks = stocks.filter(s => s.sector === 'xStocks')
  const filtered = allStocks.filter(s =>
    !search ||
    s.symbol.toLowerCase().includes(search.toLowerCase()) ||
    s.name.toLowerCase().includes(search.toLowerCase()),
  )

  const priced = allStocks.filter(s => s.price !== null)
  const withChange = priced.filter(s => s.change24h !== null)
  const gainers = [...withChange].sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))[0]
  const losers = [...withChange].sort((a, b) => (a.change24h ?? 0) - (b.change24h ?? 0))[0]

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-surface-card/50 backdrop-blur-xl p-8 sm:p-10">
        <div className="absolute inset-0 bg-grid opacity-60" />
        <span className="pointer-events-none absolute -top-24 right-10 w-72 h-72 rounded-full bg-primary/20 blur-[100px]" />
        <span className="pointer-events-none absolute -bottom-24 left-10 w-72 h-72 rounded-full bg-secondary/20 blur-[100px]" />

        <div className="relative">
          <div className="inline-flex items-center gap-2 bg-white/5 border border-white/10 text-primary text-caption font-medium px-3 py-1.5 rounded-full mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse-dot" />
            Tokenized equities · Live on-chain
          </div>
          <h1 className="text-h1 sm:text-[44px] font-bold font-display leading-tight max-w-2xl">
            Trade the world&apos;s <span className="text-gradient">biggest stocks</span>, on-chain
          </h1>
          <p className="text-lead text-ink-secondary max-w-xl mt-3">
            NVIDIA, Apple, Tesla and the S&amp;P 500 — fully backed xStocks, traded 24/7 from your wallet.
          </p>
        </div>
      </div>

      {/* Stat strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Listed Stocks" value={allStocks.length > 0 ? String(allStocks.length) : '—'} loading={loading} />
        <StatCard label="Live Prices" value={priced.length > 0 ? String(priced.length) : '—'} loading={loading} />
        <StatCard label="Top Gainer" value={gainers?.symbol ?? '—'} sub={gainers?.change24h != null ? formatChange(gainers.change24h) : ''} subColor="text-gain" loading={loading} />
        <StatCard label="Top Loser" value={losers?.symbol ?? '—'} sub={losers?.change24h != null ? formatChange(losers.change24h) : ''} subColor="text-loss" loading={loading} />
      </div>

      {/* Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
        <div className="relative flex-shrink-0">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" />
            <path d="M9.5 9.5L12 12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <input
            type="text"
            placeholder="Search stocks…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="input-elegant pl-8 w-60 py-2"
          />
        </div>
        <div className="sm:ml-auto flex items-center gap-3 text-xs text-ink-muted">
          {lastRefresh && <span>Updated {lastRefresh.toLocaleTimeString()}</span>}
          <button
            onClick={reload}
            disabled={loading}
            className="flex items-center gap-1 text-primary hover:text-primary-hover transition-colors disabled:opacity-40 text-caption"
          >
            <RefreshIcon spin={loading} />
            {loading ? 'Refreshing' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">{error}</div>
      )}

      {/* Card grid */}
      {loading && allStocks.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 text-ink-muted">
          <p className="text-3xl mb-2">🔍</p>
          <p>No stocks match your search</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(stock => (
            <AssetCard
              key={stock.contract}
              stock={stock}
              flash={flashMap[stock.symbol]}
              onSelect={() => setSelected(stock)}
            />
          ))}
        </div>
      )}

      {selected && <TradeModal stock={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function StatCard({ label, value, sub, subColor, loading }: {
  label: string; value: string; sub?: string; subColor?: string; loading: boolean
}) {
  return (
    <div className="stat-card">
      <p className="text-ink-muted text-xs mb-1">{label}</p>
      {loading && value === '—' ? (
        <div className="h-5 w-16 bg-surface-raised rounded animate-pulse" />
      ) : (
        <div className="flex items-baseline gap-2">
          <p className="text-ink-primary font-bold text-base font-display">{value}</p>
          {sub && <span className={`text-xs font-mono ${subColor}`}>{sub}</span>}
        </div>
      )}
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="rounded-2xl p-5 bg-surface-card/50 border border-white/10">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-11 h-11 rounded-2xl bg-surface-raised animate-pulse" />
        <div className="space-y-1.5">
          <div className="h-4 w-24 bg-surface-raised rounded animate-pulse" />
          <div className="h-3 w-12 bg-surface-raised rounded animate-pulse" />
        </div>
      </div>
      <div className="h-12 bg-surface-raised rounded animate-pulse mb-4" />
      <div className="flex justify-between">
        <div className="h-6 w-24 bg-surface-raised rounded animate-pulse" />
        <div className="h-6 w-16 bg-surface-raised rounded animate-pulse" />
      </div>
      <div className="grid grid-cols-2 gap-2 mt-5">
        <div className="h-9 bg-surface-raised rounded-xl animate-pulse" />
        <div className="h-9 bg-surface-raised rounded-xl animate-pulse" />
      </div>
    </div>
  )
}

function RefreshIcon({ spin }: { spin: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className={spin ? 'animate-spin' : ''}>
      <path d="M10.5 6A4.5 4.5 0 1 1 6 1.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M6 1.5L8 3.5M6 1.5L8 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}
