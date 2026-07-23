import { useState, lazy, Suspense } from 'react'
import AssetIcon from './AssetIcon'
import Sparkline from './Sparkline'
import { formatUsd } from '../lib/api'
import { getAssetLabel } from '../lib/logos'
import { tokenColor, formatChange, sectorLabel } from '../lib/assets'
import { useWatchlist } from '../contexts/WatchlistContext'
import type { Stock } from '../types'

const SwapModal = lazy(() => import('./SwapModal'))

interface AssetCardProps {
  stock: Stock
  flash?: 'gain' | 'loss'
  onSelect: () => void
}

export default function AssetCard({ stock, flash, onSelect }: AssetCardProps) {
  const { isWatched, toggle } = useWatchlist()
  const [swapSide, setSwapSide] = useState<'buy' | 'sell' | null>(null)
  const change = stock.change24h
  const color = tokenColor(stock.symbol)
  const isPositive = change !== null && change >= 0
  const watched = isWatched(stock.symbol)

  return (
    <>
      <article
        className={`group card-interactive relative w-full text-left p-5 overflow-hidden
          ${flash === 'gain' ? 'animate-flash-gain' : flash === 'loss' ? 'animate-flash-loss' : ''}`}
      >
        <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sheen to-transparent" />
        <span
          className="pointer-events-none absolute -top-20 -right-12 w-44 h-44 rounded-full blur-3xl opacity-25 group-hover:opacity-40 transition-opacity"
          style={{ backgroundColor: color }}
        />

        <div className="relative flex items-start justify-between gap-3 mb-4">
          <button
            type="button"
            onClick={onSelect}
            className="flex items-center gap-3 min-w-0 text-left rounded-lg -m-1 p-1 hover:bg-surface-hover/60 transition-colors"
          >
            <AssetIcon symbol={stock.symbol} size={44} fallbackColor={color} variant="transparent" />
            <div className="min-w-0">
              <p className="text-ink-primary font-semibold text-base leading-tight truncate font-display">
                {getAssetLabel(stock.symbol)}
              </p>
              <p className="text-ink-muted text-xs truncate">{stock.symbol}</p>
            </div>
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => { void toggle(stock.symbol) }}
              className={`p-1.5 rounded-lg border transition-all ${
                watched
                  ? 'text-primary bg-primary-muted border-primary/25'
                  : 'text-ink-muted border-transparent hover:text-primary hover:bg-primary-muted/50'
              }`}
              aria-label={watched ? 'Remove from watchlist' : 'Add to watchlist'}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill={watched ? 'currentColor' : 'none'}>
                <path
                  d="M8 1.5l1.9 3.9 4.3.6-3.1 3 .7 4.2L8 10.7l-3.8 2 .7-4.2-3.1-3 4.3-.6L8 1.5z"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <span className={`badge border ${sectorStyle(stock.sector)}`}>
              {sectorLabel(stock.sector)}
            </span>
          </div>
        </div>

        <button type="button" onClick={onSelect} className="relative mb-4 h-12 flex items-end w-full text-left">
          <Sparkline symbol={stock.symbol} sector={stock.sector} change24h={change} width={260} height={48} className="w-full" />
        </button>

        <button type="button" onClick={onSelect} className="relative flex items-end justify-between gap-2 w-full text-left">
          <div>
            <p className="text-ink-muted text-xs uppercase tracking-wider mb-0.5">Price</p>
            {stock.price !== null ? (
              <p className="text-ink-primary font-display font-semibold text-xl tabular-nums">{formatUsd(stock.price)}</p>
            ) : (
              <p className="text-ink-muted text-xl" title={stock.error ?? ''}>—</p>
            )}
          </div>
          <div className="text-right">
            <p className="text-ink-muted text-xs uppercase tracking-wider mb-0.5">24h</p>
            {change !== null ? (
              <span
                className={`inline-flex items-center gap-1 font-mono text-sm font-medium px-2 py-0.5 rounded-md ${
                  isPositive ? 'text-gain bg-gain-muted' : 'text-loss bg-loss-muted'
                }`}
              >
                {formatChange(change)}
              </span>
            ) : (
              <span className="text-ink-muted text-sm">—</span>
            )}
          </div>
        </button>

        <div className="relative grid grid-cols-2 gap-2 mt-5">
          <button
            type="button"
            onClick={() => setSwapSide('buy')}
            className="text-center text-sm font-semibold py-2 rounded-lg bg-gain/20 hover:bg-gain/30 text-gain transition-colors"
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => setSwapSide('sell')}
            className="text-center text-sm font-semibold py-2 rounded-lg bg-loss/18 hover:bg-loss/28 text-loss transition-colors"
          >
            Sell
          </button>
        </div>
      </article>

      {swapSide && (
        <Suspense fallback={null}>
          <SwapModal stock={stock} side={swapSide} onClose={() => setSwapSide(null)} />
        </Suspense>
      )}
    </>
  )
}

function sectorStyle(sector: string): string {
  const map: Record<string, string> = {
    xStocks: 'border-primary/30 text-primary bg-primary-muted',
    Crypto: 'border-secondary/30 text-secondary bg-secondary-muted',
    Stablecoin: 'border-gain/30 text-gain bg-gain-muted',
  }
  return map[sector] ?? 'border-hairline text-ink-secondary bg-surface-muted'
}
