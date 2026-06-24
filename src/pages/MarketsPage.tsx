import { useState } from 'react'
import AssetCard from '../components/AssetCard'
import TradeModal from '../components/TradeModal'
import { useStocks } from '../hooks/useStocks'
import { useUI } from '../contexts/UIContext'
import { formatChange } from '../lib/assets'
import type { Stock } from '../types'

const SECTORS = ['All', 'Stocks', 'Crypto', 'Stablecoin']
const SECTOR_MAP: Record<string, string> = { Stocks: 'xStocks' }

export default function MarketsPage() {
  const { stocks, loading, error, lastRefresh, flashMap, reload } = useStocks()
  const { search, setSearch } = useUI()
  const [sector, setSector] = useState('All')
  const [selected, setSelected] = useState<Stock | null>(null)

  const filtered = stocks.filter(s => {
    const sectorKey = SECTOR_MAP[sector] ?? sector
    const matchSector = sector === 'All' || s.sector === sectorKey
    const matchSearch =
      !search ||
      s.symbol.toLowerCase().includes(search.toLowerCase()) ||
      s.name.toLowerCase().includes(search.toLowerCase())
    return matchSector && matchSearch
  })

  const priced = stocks.filter(s => s.price !== null)
  const withChange = priced.filter(s => s.change24h !== null)
  const gainers = [...withChange].sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))[0]
  const losers = [...withChange].sort((a, b) => (a.change24h ?? 0) - (b.change24h ?? 0))[0]

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Title */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-h2 font-bold font-display">Markets</h1>
          <p className="text-ink-secondary text-sm mt-1">Every tradable asset in one live feed.</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-ink-muted">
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

      {/* Stat strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Listed Assets" value={stocks.length > 0 ? String(stocks.length) : '—'} loading={loading} />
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
            placeholder="Search assets…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="input-elegant pl-8 w-52 py-2"
          />
        </div>

        <div className="flex gap-1.5 flex-wrap">
          {SECTORS.map(s => (
            <button
              key={s}
              onClick={() => setSector(s)}
              className={`text-caption px-3 py-1.5 rounded-full border font-medium transition-all ${
                sector === s
                  ? 'bg-primary-muted border-primary/40 text-primary shadow-glow'
                  : 'border-hairline text-ink-muted hover:border-hairline-strong hover:text-ink-secondary bg-surface-card/50'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">{error}</div>
      )}

      {/* Card grid */}
      {loading && stocks.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 text-ink-muted">
          <p className="text-3xl mb-2">🔍</p>
          <p>No assets match your filters</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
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
