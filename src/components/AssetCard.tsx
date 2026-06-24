import AssetIcon from './AssetIcon'
import Sparkline from './Sparkline'
import { uniswapBuyUrl, uniswapSellUrl, formatUsd } from '../lib/api'
import { getAssetLabel } from '../lib/logos'
import { tokenColor, formatChange, sectorLabel } from '../lib/assets'
import type { Stock } from '../types'

interface AssetCardProps {
  stock: Stock
  flash?: 'gain' | 'loss'
  onSelect: () => void
}

export default function AssetCard({ stock, flash, onSelect }: AssetCardProps) {
  const change = stock.change24h
  const color = tokenColor(stock.symbol)
  const isPositive = change !== null && change >= 0

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative w-full text-left rounded-2xl p-5 overflow-hidden transition-all duration-300
        bg-surface-card/70 border border-white/10 backdrop-blur-xl shadow-card
        hover:-translate-y-1 hover:border-primary/40 hover:shadow-glow
        ${flash === 'gain' ? 'animate-flash-gain' : flash === 'loss' ? 'animate-flash-loss' : ''}`}
    >
      {/* Ambient glow tinted by token color */}
      <span
        className="pointer-events-none absolute -top-16 -right-16 w-40 h-40 rounded-full blur-3xl opacity-30 group-hover:opacity-60 transition-opacity"
        style={{ backgroundColor: color }}
      />

      {/* Top row: icon + name + sector */}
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
        <span className={`badge border shrink-0 ${sectorStyle(stock.sector)}`}>
          {sectorLabel(stock.sector)}
        </span>
      </div>

      {/* Sparkline */}
      <div className="relative mb-4 h-12 flex items-end">
        <Sparkline symbol={stock.symbol} sector={stock.sector} change24h={change} width={260} height={48} className="w-full" />
      </div>

      {/* Price + change */}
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

      {/* Buy / Sell */}
      <div className="relative grid grid-cols-2 gap-2 mt-5" onClick={e => e.stopPropagation()}>
        <a
          href={uniswapBuyUrl(stock.contract, stock.chain)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-center text-sm font-semibold py-2 rounded-xl bg-gain/15 hover:bg-gain/25 text-gain border border-gain/30 transition-all"
        >
          Buy
        </a>
        <a
          href={uniswapSellUrl(stock.contract, stock.chain)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-center text-sm font-semibold py-2 rounded-xl bg-loss/10 hover:bg-loss/20 text-loss border border-loss/25 transition-all"
        >
          Sell
        </a>
      </div>
    </button>
  )
}

function sectorStyle(sector: string): string {
  const map: Record<string, string> = {
    xStocks: 'border-primary/30 text-primary bg-primary-muted',
    Crypto: 'border-secondary/30 text-secondary bg-secondary-muted',
    Stablecoin: 'border-gain/30 text-gain bg-gain-muted',
  }
  return map[sector] ?? 'border-white/10 text-ink-secondary bg-surface-muted'
}
