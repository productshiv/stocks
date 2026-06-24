import { useState } from 'react'
import AssetIcon from './AssetIcon'
import Sparkline from './Sparkline'
import SwapModal from './SwapModal'
import { formatUsd } from '../lib/api'
import { getAssetLabel } from '../lib/logos'
import { tokenColor, formatChange, sectorLabel } from '../lib/assets'
import { useWatchlist } from '../contexts/WatchlistContext'
import type { Stock } from '../types'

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
      <button
        type="button"
        onClick={onSelect}
        className={`group card-interactive relative w-full text-left p-5 overflow-hidden
          ${flash === 'gain' ? 'animate-flash-gain' : flash === 'loss' ? 'animate-flash-loss' : ''}`}
      >
        <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sheen to-transparent" />
        <span
          className="pointer-events-none absolute -top-16 -right-16 w-40 h-40 rounded-full blur-2xl opacity-40 group-hover:opacity-70 transition-opacity"
          style={{ backgroundColor: color }}
        />

        <div className="relative flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="rounded-2xl p-[2px]"
              style={{ background: `linear-gradient(135deg, ${color}55, transparent)` }}
            >
              <AssetIcon symbol={stock.symbol} size={44} fallbackColor={color} />
            </div>
            <div className="min-w-0">
              <p className="text-ink-primary font-semibold text-base leading-tight truncate font-display">
                {getAssetLabel(stock.symbol)}
              </p>
              <p className="text-ink-muted text-xs truncate">{stock.symbol}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={e => { e.stopPropagation(); void toggle(stock.symbol) }}
              className={`p-1.5 rounded-lg border transition-all ${
                watched
                  ? 'text-primary bg-primary-muted border-primary/30'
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

        <div className="relative mb-4 h-12 flex items-end">
          <Sparkline symbol={stock.symbol} sector={stock.sector} change24h={change} width={260} height={48} className="w-full" />
        </div>

        <div className="relative flex items-end justify-between gap-2">
          <div>
            <p className="text-ink-muted text-[11px] uppercase tracking-wider mb-0.5">Price</p>
            {stock.price !== null ? (
              <p className="text-ink-primary font-display font-bold text-xl tabular-nums">{formatUsd(stock.price)}</p>
            ) : (
              <p className="text-ink-muted text-xl" title={stock.error ?? ''}>—</p>
            )}
          </div>
          <div className="text-right">
            <p className="text-ink-muted text-[11px] uppercase tracking-wider mb-0.5">24h</p>
            {change !== null ? (
              <span
                className={`inline-flex items-center gap-1 font-mono text-sm font-semibold px-2 py-0.5 rounded-lg ${
                  isPositive ? 'text-gain bg-gain-muted' : 'text-loss bg-loss-muted'
                }`}
              >
                {isPositive ? '▲' : '▼'} {formatChange(change)}
              </span>
            ) : (
              <span className="text-ink-muted text-sm">—</span>
            )}
          </div>
        </div>

        <div className="relative grid grid-cols-2 gap-2 mt-5" onClick={e => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setSwapSide('buy')}
            className="text-center text-sm font-semibold py-2 rounded-xl bg-gain/15 hover:bg-gain/25 text-gain border border-gain/30 transition-all"
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => setSwapSide('sell')}
            className="text-center text-sm font-semibold py-2 rounded-xl bg-loss/10 hover:bg-loss/20 text-loss border border-loss/25 transition-all"
          >
            Sell
          </button>
        </div>
      </button>

      {swapSide && (
        <SwapModal stock={stock} side={swapSide} onClose={() => setSwapSide(null)} />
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
