import { useState, lazy, Suspense } from 'react'
import AssetIcon from './AssetIcon'
import Sparkline from './Sparkline'
import { formatUsd } from '../lib/api'
import { getAssetLabel } from '../lib/logos'
import { tokenColor, formatChange } from '../lib/assets'
import type { Stock } from '../types'

const SwapModal = lazy(() => import('./SwapModal'))

interface CryptoBoardProps {
  stocks: Stock[]
  onSelect: (stock: Stock) => void
}

/**
 * Dedicated Crypto browse layout: a large featured hero for the primary asset (native
 * coins like ETH) and a compact, dense list for stablecoins/others — reads far better
 * than a sparse 4-column grid when there are only a handful of crypto assets.
 */
export default function CryptoBoard({ stocks, onSelect }: CryptoBoardProps) {
  const [swap, setSwap] = useState<{ stock: Stock; side: 'buy' | 'sell' } | null>(null)

  // Feature native/large-cap coins; group stablecoins into the list below.
  const featured = stocks.filter(s => s.sector === 'Crypto')
  const rest = stocks.filter(s => s.sector !== 'Crypto')

  return (
    <>
      {featured.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {featured.map(stock => (
            <FeaturedCard
              key={stock.contract}
              stock={stock}
              onSelect={() => onSelect(stock)}
              onBuy={() => setSwap({ stock, side: 'buy' })}
              onSell={() => setSwap({ stock, side: 'sell' })}
            />
          ))}
        </div>
      )}

      {rest.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-ink-secondary uppercase tracking-wider">
            {rest.every(s => s.sector === 'Stablecoin') ? 'Stablecoins' : 'Other assets'}
          </h2>
          <div className="card divide-y divide-hairline overflow-hidden">
            {rest.map(stock => (
              <CryptoRow
                key={stock.contract}
                stock={stock}
                onSelect={() => onSelect(stock)}
                onBuy={() => setSwap({ stock, side: 'buy' })}
                onSell={() => setSwap({ stock, side: 'sell' })}
              />
            ))}
          </div>
        </section>
      )}

      {swap && (
        <Suspense fallback={null}>
          <SwapModal stock={swap.stock} side={swap.side} onClose={() => setSwap(null)} />
        </Suspense>
      )}
    </>
  )
}

function FeaturedCard({ stock, onSelect, onBuy, onSell }: {
  stock: Stock; onSelect: () => void; onBuy: () => void; onSell: () => void
}) {
  const change = stock.change24h
  const color = tokenColor(stock.symbol)
  const isPositive = change !== null && change >= 0

  return (
    <div className="card-interactive relative p-6 overflow-hidden">
      <span
        className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full blur-3xl opacity-30"
        style={{ backgroundColor: color }}
      />
      <button type="button" onClick={onSelect} className="relative w-full text-left">
        <div className="flex items-center gap-3 mb-5">
          <AssetIcon symbol={stock.symbol} size={52} fallbackColor={color} variant="transparent" />
          <div className="min-w-0">
            <p className="text-ink-primary font-semibold text-lg leading-tight truncate font-display">
              {getAssetLabel(stock.symbol)}
            </p>
            <p className="text-ink-muted text-sm">{stock.symbol}</p>
          </div>
        </div>

        <div className="h-20 flex items-end mb-5">
          <Sparkline symbol={stock.symbol} sector={stock.sector} change24h={change} width={420} height={80} className="w-full" />
        </div>

        <div className="flex items-end justify-between gap-2">
          <div>
            {stock.price !== null
              ? <p className="text-ink-primary font-display font-bold text-3xl tabular-nums">{formatUsd(stock.price)}</p>
              : <p className="text-ink-muted text-3xl">—</p>}
          </div>
          {change !== null && (
            <span className={`inline-flex items-center gap-1 font-mono text-sm font-semibold px-2.5 py-1 rounded-lg ${
              isPositive ? 'text-gain bg-gain-muted' : 'text-loss bg-loss-muted'
            }`}>
              {isPositive ? '▲' : '▼'} {formatChange(change)}
            </span>
          )}
        </div>
      </button>

      <div className="relative grid grid-cols-2 gap-2 mt-5">
        <button
          type="button"
          onClick={onBuy}
          className="text-center text-sm font-semibold py-2.5 rounded-xl bg-gain/15 hover:bg-gain/25 text-gain border border-gain/30 transition-all"
        >
          Buy
        </button>
        <button
          type="button"
          onClick={onSell}
          className="text-center text-sm font-semibold py-2.5 rounded-xl bg-loss/10 hover:bg-loss/20 text-loss border border-loss/25 transition-all"
        >
          Sell
        </button>
      </div>
    </div>
  )
}

function CryptoRow({ stock, onSelect, onBuy, onSell }: {
  stock: Stock; onSelect: () => void; onBuy: () => void; onSell: () => void
}) {
  const change = stock.change24h
  const color = tokenColor(stock.symbol)
  const isPositive = change !== null && change >= 0

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <button type="button" onClick={onSelect} className="flex items-center gap-3 min-w-0 flex-1 text-left">
        <AssetIcon symbol={stock.symbol} size={38} fallbackColor={color} variant="transparent" />
        <div className="min-w-0">
          <p className="text-ink-primary font-medium text-sm truncate">{getAssetLabel(stock.symbol)}</p>
          <p className="text-ink-muted text-xs">{stock.symbol}</p>
        </div>
      </button>

      <div className="hidden sm:block w-24 h-8">
        <Sparkline symbol={stock.symbol} sector={stock.sector} change24h={change} width={96} height={32} className="w-full" />
      </div>

      <div className="text-right w-24 shrink-0">
        {stock.price !== null
          ? <p className="text-ink-primary font-mono text-sm tabular-nums">{formatUsd(stock.price)}</p>
          : <p className="text-ink-muted text-sm">—</p>}
        {change !== null && (
          <p className={`text-xs font-mono ${isPositive ? 'text-gain' : 'text-loss'}`}>
            {isPositive ? '+' : ''}{formatChange(change)}
          </p>
        )}
      </div>

      <div className="flex gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onBuy}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-gain/15 hover:bg-gain/25 text-gain border border-gain/30 transition-all"
        >
          Buy
        </button>
        <button
          type="button"
          onClick={onSell}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-loss/10 hover:bg-loss/20 text-loss border border-loss/25 transition-all"
        >
          Sell
        </button>
      </div>
    </div>
  )
}
