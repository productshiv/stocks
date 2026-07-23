import AssetCard from '../components/AssetCard'
import { useStocks } from '../hooks/useStocks'
import { useWatchlist } from '../contexts/WatchlistContext'
import { useUI } from '../contexts/UIContext'

interface WatchlistPageProps {
  onBrowseMarkets: () => void
}

export default function WatchlistPage({ onBrowseMarkets }: WatchlistPageProps) {
  const { stocks, loading: stocksLoading, error: stocksError, flashMap, reload } = useStocks()
  const { symbols, loading: watchlistLoading, error: watchlistError } = useWatchlist()
  const { search, openStock } = useUI()

  const loading = stocksLoading || watchlistLoading
  const error = stocksError || watchlistError

  const watched = stocks.filter(s => {
    if (!symbols.has(s.symbol)) return false
    if (!search) return true
    const q = search.toLowerCase()
    return s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
  })

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-h2 font-bold font-display">Watchlist</h1>
          <p className="text-ink-secondary text-sm mt-1">
            {symbols.size > 0
              ? `${symbols.size} saved asset${symbols.size === 1 ? '' : 's'} with live prices.`
              : 'Star assets on Markets to track them here.'}
          </p>
        </div>
        <button
          onClick={reload}
          disabled={loading}
          className="text-caption text-primary hover:text-primary-hover transition-colors disabled:opacity-40"
        >
          {loading ? 'Refreshing…' : 'Refresh prices'}
        </button>
      </div>

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">{error}</div>
      )}

      {loading && watched.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-2xl p-5 bg-surface-card/50 border border-hairline h-64 animate-pulse" />
          ))}
        </div>
      ) : watched.length === 0 ? (
        <div className="text-center py-20 text-ink-muted">
          <div className="mx-auto mb-3 w-14 h-14 rounded-2xl bg-surface-muted border border-hairline flex items-center justify-center text-ink-secondary">
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden>
              <path
                d="M13 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L13 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L13 3.5z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <p className="text-ink-secondary font-medium">Your watchlist is empty</p>
          <p className="text-sm mt-1 max-w-sm mx-auto">
            Browse Markets and tap the star on any asset to save it here.
          </p>
          <button
            onClick={onBrowseMarkets}
            className="mt-6 inline-flex items-center gap-2 bg-neon-cyan text-[#04121A] font-semibold text-sm px-5 py-2.5 rounded-xl shadow-glow hover:brightness-110 transition-all"
          >
            Browse Markets
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {watched.map(stock => (
            <AssetCard
              key={stock.contract}
              stock={stock}
              flash={flashMap[stock.symbol]}
              onSelect={() => openStock(stock)}
            />
          ))}
        </div>
      )}

    </div>
  )
}
