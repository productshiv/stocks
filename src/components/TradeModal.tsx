import AssetIcon from './AssetIcon'
import PriceChart from './PriceChart'
import { uniswapBuyUrl, uniswapSellUrl, formatUsd } from '../lib/api'
import { getAssetLabel } from '../lib/logos'
import { tokenColor, formatChange, chainLabel } from '../lib/assets'
import type { Stock } from '../types'

interface TradeModalProps {
  stock: Stock
  onClose: () => void
}

export default function TradeModal({ stock, onClose }: TradeModalProps) {
  const change = stock.change24h
  const isPositive = change !== null && change >= 0
  const color = tokenColor(stock.symbol)
  const chain = chainLabel(stock.chain)

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative bg-surface-card/90 border border-white/10 rounded-2xl p-6 w-full max-w-sm shadow-card-hover animate-slide-up space-y-5 overflow-hidden backdrop-blur-2xl"
        onClick={e => e.stopPropagation()}
      >
        <span
          className="pointer-events-none absolute -top-20 -right-16 w-48 h-48 rounded-full blur-3xl opacity-30"
          style={{ backgroundColor: color }}
        />

        {/* Token header */}
        <div className="relative flex items-center gap-3">
          <div className="rounded-2xl p-[2px]" style={{ background: `linear-gradient(135deg, ${color}66, transparent)` }}>
            <AssetIcon symbol={stock.symbol} size={48} fallbackColor={color} />
          </div>
          <div>
            <h2 className="text-ink-primary text-h3 font-semibold font-display">{getAssetLabel(stock.symbol)}</h2>
            <p className="text-ink-secondary text-sm">{stock.symbol}</p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto text-ink-muted hover:text-ink-primary transition-colors w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Price chart */}
        <div className="relative">
          <PriceChart symbol={stock.symbol} sector={stock.sector} change24h={change} />
        </div>

        {/* Price block */}
        <div className="relative bg-surface-raised/70 border border-white/10 rounded-xl p-4">
          <p className="text-ink-muted text-xs mb-1">Current Price</p>
          <p className="text-ink-primary text-3xl font-bold font-display tabular-nums">
            {stock.price !== null ? formatUsd(stock.price) : '—'}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className={`text-sm font-mono font-semibold ${isPositive ? 'text-gain' : 'text-loss'}`}>
              {change !== null ? <>{isPositive ? '▲' : '▼'} {formatChange(change)} (24h)</> : '—'}
            </span>
            <span className="text-ink-muted text-xs">· {chain}</span>
          </div>
        </div>

        {/* Meta */}
        <div className="relative space-y-2">
          {[
            { label: 'Sector', value: stock.sector },
            { label: 'Chain', value: chain },
            { label: 'Contract', value: `${stock.contract.slice(0, 8)}…${stock.contract.slice(-6)}` },
          ].map(({ label, value }) => (
            <div key={label} className="flex items-center justify-between text-sm">
              <span className="text-ink-muted">{label}</span>
              <span className="text-ink-secondary font-mono text-xs">{value}</span>
            </div>
          ))}
        </div>

        {/* CTA */}
        <div className="relative grid grid-cols-2 gap-3">
          <a
            href={uniswapBuyUrl(stock.contract, stock.chain)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 bg-gain hover:bg-gain/90 text-[#04140C] font-semibold py-3 rounded-xl transition-all text-sm shadow-glow-gain"
          >
            ▲ Buy {stock.symbol}
          </a>
          <a
            href={uniswapSellUrl(stock.contract, stock.chain)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 bg-loss hover:bg-loss/90 text-[#1A0608] font-semibold py-3 rounded-xl transition-all text-sm"
          >
            ▼ Sell {stock.symbol}
          </a>
        </div>

        <p className="relative text-ink-muted text-xs text-center">Trades execute on Uniswap — connect your wallet there.</p>
      </div>
    </div>
  )
}
