import AssetCard from '../components/AssetCard'
import CryptoBoard from '../components/CryptoBoard'
import { useStocks } from '../hooks/useStocks'
import { useUI } from '../contexts/UIContext'
import { formatChange } from '../lib/assets'
import {
  MARKET_SECTIONS,
  matchesMarketCategory,
} from '../lib/assetCategories'
import { marketCategoryForNav, marketsPageTitle, type NavKey } from '../lib/nav'
import type { Stock } from '../types'

interface MarketsPageProps {
  nav: NavKey
}

export default function MarketsPage({ nav }: MarketsPageProps) {
  const { stocks, loading, error, lastRefresh, flashMap, reload } = useStocks()
  const { search, setSearch, openStock } = useUI()
  const categoryFilter = marketCategoryForNav(nav)
  const pageTitle = marketsPageTitle(nav)

  const matchesSearch = (s: Stock) =>
    !search
    || s.symbol.toLowerCase().includes(search.toLowerCase())
    || s.name.toLowerCase().includes(search.toLowerCase())

  const filtered = stocks.filter(s =>
    matchesMarketCategory(s, categoryFilter) && matchesSearch(s),
  )

  const sections = categoryFilter === 'all'
    ? MARKET_SECTIONS
        .map(section => ({
          ...section,
          items: stocks.filter(s =>
            matchesMarketCategory(s, section.key) && matchesSearch(s),
          ),
        }))
        .filter(section => section.items.length > 0)
    : [{ key: categoryFilter, label: pageTitle, items: filtered }]

  const priced = filtered.filter(s => s.price !== null)
  const withChange = priced.filter(s => s.change24h !== null)
  const gainers = [...withChange].sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))[0]
  const losers = [...withChange].sort((a, b) => (a.change24h ?? 0) - (b.change24h ?? 0))[0]
  const scopeLabel = search
    ? `Matching “${search.trim()}”`
    : categoryFilter === 'all'
      ? 'Across all markets'
      : `In ${pageTitle}`

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-h2 font-bold font-display">{pageTitle}</h1>
          <p className="text-ink-secondary text-sm mt-1">
            {categoryFilter === 'all'
              ? 'Stocks, crypto, ETFs, and indices — one live feed.'
              : `Browse ${pageTitle.toLowerCase()} with live prices.`}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-ink-muted">
          {lastRefresh && <span>Updated {lastRefresh.toLocaleTimeString()}</span>}
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="flex items-center gap-1 text-primary hover:text-primary-hover transition-colors disabled:opacity-40 text-caption"
          >
            <RefreshIcon spin={loading} />
            {loading ? 'Refreshing' : 'Refresh'}
          </button>
        </div>
      </div>

      <div>
        <p className="text-ink-muted text-xs mb-2">{scopeLabel}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Listed Assets" value={filtered.length > 0 ? String(filtered.length) : '—'} loading={loading} />
          <StatCard label="Live Prices" value={priced.length > 0 ? String(priced.length) : '—'} loading={loading} />
          <StatCard label="Top Gainer" value={gainers?.symbol ?? '—'} sub={gainers?.change24h != null ? formatChange(gainers.change24h) : ''} subColor="text-gain" loading={loading} />
          <StatCard label="Top Loser" value={losers?.symbol ?? '—'} sub={losers?.change24h != null ? formatChange(losers.change24h) : ''} subColor="text-loss" loading={loading} />
        </div>
      </div>

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm" role="alert">
          {error}
        </div>
      )}

      {loading && stocks.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 text-ink-muted">
          <div className="mx-auto mb-3 w-12 h-12 rounded-xl bg-surface-muted border border-hairline flex items-center justify-center text-ink-secondary">
            <SearchIcon />
          </div>
          {search.trim() ? (
            <>
              <p className="text-ink-secondary font-medium">No results for “{search.trim()}”</p>
              <p className="text-sm mt-1">Try another ticker or name in {pageTitle.toLowerCase()}.</p>
              <button
                type="button"
                onClick={() => setSearch('')}
                className="mt-4 text-sm font-medium text-primary hover:text-primary-hover transition-colors"
              >
                Clear search
              </button>
            </>
          ) : (
            <>
              <p className="text-ink-secondary font-medium">No assets in {pageTitle}</p>
              <p className="text-sm mt-1">This category is empty right now — check back after the next refresh.</p>
            </>
          )}
        </div>
      ) : categoryFilter === 'crypto' ? (
        <CryptoBoard stocks={filtered} onSelect={openStock} />
      ) : (
        <div className="space-y-10">
          {sections.map(section => (
            <section key={section.key}>
              {categoryFilter === 'all' && (
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-semibold font-display text-ink-primary">{section.label}</h2>
                  <span className="text-ink-muted text-xs">{section.items.length} assets</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {section.items.map(stock => (
                  <AssetCard
                    key={stock.contract}
                    stock={stock}
                    flash={flashMap[stock.symbol]}
                    onSelect={() => openStock(stock)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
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

function SearchIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M15 15l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
