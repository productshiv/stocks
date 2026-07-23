import { useState } from 'react'
import AssetCard from '../components/AssetCard'
import TradeModal from '../components/TradeModal'
import Sparkline from '../components/Sparkline'
import Globe from '../components/Globe'
import { useStocks } from '../hooks/useStocks'
import { useUI } from '../contexts/UIContext'
import { formatChange } from '../lib/assets'
import type { Stock } from '../types'

export default function StocksPage() {
  const { stocks, loading, error, lastRefresh, flashMap, reload } = useStocks()
  const { search, setSearch } = useUI()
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
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl glass p-8 sm:p-10">
        <div className="absolute inset-0 bg-grid opacity-60" />
        <span className="pointer-events-none absolute -bottom-24 left-10 w-72 h-72 rounded-full bg-secondary/20 blur-[100px]" />

        <div className="relative flex items-center justify-between gap-6">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 bg-panel-2 border border-hairline text-primary text-caption font-medium px-3 py-1.5 rounded-full mb-5">
              <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse-dot" />
              Tokenized equities · Live prices
            </div>
            <h1 className="text-h1 sm:text-[44px] font-bold font-display leading-[1.08]">
              Trade the world&apos;s <span className="text-gradient">biggest stocks</span>, from anywhere
            </h1>
            <p className="text-lead text-ink-secondary mt-3">
              NVIDIA, Apple, Tesla and hundreds more tokenized equities — best price across venues, traded 24/7 from your wallet.
            </p>
          </div>

          {/* Globe (desktop only) */}
          <div className="hidden xl:block shrink-0 -my-4 -mr-4">
            <Globe />
          </div>
        </div>
      </div>

      {/* Stat strip with sparklines */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Listed Stocks" value={allStocks.length > 0 ? String(allStocks.length) : '—'} loading={loading} glyph="chart" />
        <StatCard label="Live Prices" value={priced.length > 0 ? String(priced.length) : '—'} loading={loading} glyph="pulse" />
        <StatCard
          label="Top Gainer"
          value={gainers?.symbol ?? '—'}
          sub={gainers?.change24h != null ? formatChange(gainers.change24h) : ''}
          subColor="text-gain"
          spark={gainers}
          loading={loading}
        />
        <StatCard
          label="Top Loser"
          value={losers?.symbol ?? '—'}
          sub={losers?.change24h != null ? formatChange(losers.change24h) : ''}
          subColor="text-loss"
          spark={losers}
          loading={loading}
        />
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
          <div className="mx-auto mb-3 w-12 h-12 rounded-xl bg-surface-muted border border-hairline flex items-center justify-center text-ink-secondary">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
              <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.5" />
              <path d="M15 15l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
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

function StatCard({ label, value, sub, subColor, loading, spark, glyph }: {
  label: string
  value: string
  sub?: string
  subColor?: string
  loading: boolean
  spark?: Stock
  glyph?: 'chart' | 'pulse'
}) {
  return (
    <div className="stat-card flex items-center justify-between gap-3">
      <div className="min-w-0">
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
      <div className="w-16 h-9 flex items-center justify-end shrink-0 text-primary/60">
        {spark ? (
          <Sparkline symbol={spark.symbol} sector={spark.sector} change24h={spark.change24h} width={64} height={32} />
        ) : glyph === 'pulse' ? (
          <svg width="56" height="28" viewBox="0 0 56 28" fill="none" className="text-primary/50">
            <path d="M2 14h10l4-9 6 18 4-9h8l4 6 4-6h8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="56" height="28" viewBox="0 0 56 28" fill="none" className="text-primary/50">
            <path d="M2 22l12-8 10 5L54 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="rounded-2xl p-5 bg-surface-card/50 border border-hairline">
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
