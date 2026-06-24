import { useState, useEffect } from 'react'
import { fetchStocks, uniswapBuyUrl, uniswapSellUrl, formatUsd } from '../lib/api'
import AssetIcon from '../components/AssetIcon'
import Sparkline from '../components/Sparkline'
import PriceChart from '../components/PriceChart'
import { getAssetLabel } from '../lib/logos'
import type { Stock } from '../types'

const SECTORS = ['All', 'Stocks', 'Crypto', 'Stablecoin']
const SECTOR_MAP: Record<string, string> = { Stocks: 'xStocks' }

function formatChange(change: number | null): string {
  if (change === null || isNaN(change)) return '—'
  const sign = change >= 0 ? '+' : ''
  return `${sign}${change.toFixed(2)}%`
}

const TOKEN_COLORS: Record<string, string> = {
  // xStocks
  NVDAx: '#76b900', AAPLx: '#a2aaad', TSLAx: '#cc0000', MSFTx: '#00a4ef',
  GOOGLx: '#4285f4', SPYx: '#ff9900', QQQx: '#5ac8fa',
  // Crypto
  WBTC: '#f7931a', ETH: '#627eea', LINK: '#2a5ada', UNI: '#ff007a',
  AAVE: '#b6509e', MKR: '#1aab9b', CRV: '#d90000', LDO: '#f08c00',
  USDT: '#26a17b', USDC: '#2775ca',
}

function tokenColor(symbol: string) {
  return TOKEN_COLORS[symbol] ?? '#3b82f6'
}

export default function MarketsPage() {
  const [stocks, setStocks] = useState<Stock[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sector, setSector] = useState('All')
  const [search, setSearch] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [selected, setSelected] = useState<Stock | null>(null)
  const [prevPrices, setPrevPrices] = useState<Record<string, number>>({})
  const [flashMap, setFlashMap] = useState<Record<string, 'gain' | 'loss'>>({})

  async function load() {
    setLoading(true)
    setError('')
    try {
      const data = await fetchStocks()
      const next = data.stocks
      const flashes: Record<string, 'gain' | 'loss'> = {}
      next.forEach(s => {
        if (s.price !== null) {
          const old = prevPrices[s.symbol]
          if (old !== undefined && old !== s.price) {
            flashes[s.symbol] = s.price > old ? 'gain' : 'loss'
          }
        }
      })
      if (Object.keys(flashes).length > 0) {
        setFlashMap(flashes)
        setTimeout(() => setFlashMap({}), 700)
      }
      setPrevPrices(Object.fromEntries(next.filter(s => s.price !== null).map(s => [s.symbol, s.price!])))
      setStocks(next)
      setLastRefresh(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load market data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])
  useEffect(() => {
    const id = setInterval(() => { void load() }, 30_000)
    return () => clearInterval(id)
  }, [])

  const filtered = stocks.filter(s => {
    const sectorKey = SECTOR_MAP[sector] ?? sector
    const matchSector = sector === 'All' || s.sector === sectorKey
    const matchSearch = !search || s.symbol.toLowerCase().includes(search.toLowerCase()) || s.name.toLowerCase().includes(search.toLowerCase())
    return matchSector && matchSearch
  })

  const priced = stocks.filter(s => s.price !== null)
  const withChange = priced.filter(s => s.change24h !== null)
  const gainers = [...withChange].sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))[0]
  const losers = [...withChange].sort((a, b) => (a.change24h ?? 0) - (b.change24h ?? 0))[0]

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-5">

      {/* Stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Listed Assets" value={stocks.length > 0 ? String(stocks.length) : '—'} loading={loading} />
        <StatCard label="Live Prices" value={priced.length > 0 ? String(priced.length) : '—'} loading={loading} />
        <StatCard
          label="Top Gainer"
          value={gainers ? gainers.symbol : '—'}
          sub={gainers?.change24h != null ? formatChange(gainers.change24h) : ''}
          subColor="text-gain"
          loading={loading}
        />
        <StatCard
          label="Top Loser"
          value={losers ? losers.symbol : '—'}
          sub={losers?.change24h != null ? formatChange(losers.change24h) : ''}
          subColor="text-loss"
          loading={loading}
        />
      </div>

      {/* Filter bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
        <div className="relative flex-shrink-0">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none">
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2"/>
            <path d="M9.5 9.5L12 12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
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
                  ? 'bg-primary-muted border-primary/30 text-primary'
                  : 'border-surface-border text-ink-muted hover:border-ink-dim hover:text-ink-secondary bg-white'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="sm:ml-auto flex items-center gap-3 text-xs text-ink-muted">
          {lastRefresh && <span>{lastRefresh.toLocaleTimeString()}</span>}
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1 text-primary hover:text-primary-hover transition-colors disabled:opacity-40 text-caption"
          >
            <RefreshIcon spin={loading} />
            {loading ? 'Refreshing' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="card overflow-hidden">
        {/* Header row */}
        <div className="grid grid-cols-[2fr_88px_1fr_1fr_1fr_120px] px-5 py-3 border-b border-surface-border bg-surface-raised">
          <span className="text-ink-muted text-xs font-medium uppercase tracking-wider">Asset</span>
          <span className="text-ink-muted text-xs font-medium uppercase tracking-wider hidden sm:block">Chart</span>
          <span className="text-ink-muted text-xs font-medium uppercase tracking-wider text-right">Price</span>
          <span className="text-ink-muted text-xs font-medium uppercase tracking-wider text-right">24h</span>
          <span className="text-ink-muted text-xs font-medium uppercase tracking-wider text-right hidden sm:block">Sector</span>
          <span className="text-ink-muted text-xs font-medium uppercase tracking-wider text-right">Trade</span>
        </div>

        {loading && stocks.length === 0 ? (
          <SkeletonRows />
        ) : filtered.length === 0 ? (
          <div className="px-5 py-16 text-center text-ink-muted">
            <p className="text-2xl mb-2">🔍</p>
            <p>No assets match your filters</p>
          </div>
        ) : (
          <div className="divide-y divide-surface-border">
            {filtered.map(stock => (
              <StockRow
                key={stock.contract}
                stock={stock}
                flash={flashMap[stock.symbol]}
                change={stock.change24h}
                onSelect={() => setSelected(stock)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Trade modal */}
      {selected && <TradeModal stock={selected} change={selected.change24h} onClose={() => setSelected(null)} />}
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
          <p className="text-ink-primary font-bold text-base">{value}</p>
          {sub && <span className={`text-xs font-mono ${subColor}`}>{sub}</span>}
        </div>
      )}
    </div>
  )
}

function StockRow({ stock, flash, change, onSelect }: {
  stock: Stock
  flash?: 'gain' | 'loss'
  change: number | null
  onSelect: () => void
}) {
  const color = tokenColor(stock.symbol)
  const isPositive = change !== null && change >= 0

  return (
    <div
      className={`grid grid-cols-[2fr_88px_1fr_1fr_1fr_120px] px-5 py-3.5 hover:bg-surface-hover/50 transition-all cursor-pointer ${
        flash === 'gain' ? 'animate-flash-gain' : flash === 'loss' ? 'animate-flash-loss' : ''
      }`}
      onClick={onSelect}
    >
      {/* Asset */}
      <div className="flex items-center gap-3 min-w-0">
        <AssetIcon symbol={stock.symbol} size={36} fallbackColor={color} />
        <div className="min-w-0">
          <p className="text-ink-primary font-semibold text-sm">{getAssetLabel(stock.symbol)}</p>
          <p className="text-ink-muted text-xs truncate">{stock.symbol}</p>
        </div>
      </div>

      {/* Chart */}
      <div className="hidden sm:flex items-center">
        <Sparkline symbol={stock.symbol} sector={stock.sector} change24h={change} />
      </div>

      {/* Price */}
      <div className="flex items-center justify-end">
        {stock.price !== null ? (
          <span className="text-ink-primary font-mono text-sm font-medium">
            {formatUsd(stock.price)}
          </span>
        ) : (
          <span className="text-ink-muted text-sm" title={stock.error ?? ''}>—</span>
        )}
      </div>

      {/* 24h change */}
      <div className="flex items-center justify-end">
        {change !== null ? (
          <span className={`font-mono text-sm font-medium ${isPositive ? 'text-gain' : 'text-loss'}`}>
            {isPositive ? '▲' : '▼'} {formatChange(change)}
          </span>
        ) : (
          <span className="text-ink-muted text-sm">—</span>
        )}
      </div>

      {/* Sector */}
      <div className="items-center justify-end hidden sm:flex">
        <span className={`badge border ${sectorStyle(stock.sector)}`}>
          {stock.sector === 'xStocks' ? 'Stocks' : stock.sector}
        </span>
      </div>

      {/* Trade */}
      <div className="flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
        <a
          href={uniswapBuyUrl(stock.contract, stock.chain)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs bg-gain-muted hover:bg-gain/10 text-gain border border-gain/20 px-2.5 py-1 rounded-lg transition-colors font-medium"
        >
          Buy
        </a>
        <a
          href={uniswapSellUrl(stock.contract, stock.chain)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs bg-loss-muted hover:bg-loss/10 text-loss border border-loss/20 px-2.5 py-1 rounded-lg transition-colors font-medium"
        >
          Sell
        </a>
      </div>
    </div>
  )
}

function TradeModal({ stock, change, onClose }: { stock: Stock; change: number | null; onClose: () => void }) {
  const isPositive = change !== null && change >= 0
  const color = tokenColor(stock.symbol)
  const chainLabel = stock.chain.replace('-mainnet', '').replace('arb-one', 'Arbitrum').replace('bsc', 'BNB')

  return (
    <div
      className="fixed inset-0 bg-ink-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white border border-surface-border rounded-2xl p-6 w-full max-w-sm shadow-card-hover animate-slide-up space-y-5"
        onClick={e => e.stopPropagation()}
      >
        {/* Token header */}
        <div className="flex items-center gap-3">
          <AssetIcon symbol={stock.symbol} size={48} fallbackColor={color} />
          <div>
            <h2 className="text-ink-primary text-h3 font-semibold">{getAssetLabel(stock.symbol)}</h2>
            <p className="text-ink-secondary text-sm">{stock.symbol}</p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto text-ink-muted hover:text-ink-primary transition-colors w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </button>
        </div>

        {/* Price chart */}
        <PriceChart symbol={stock.symbol} sector={stock.sector} change24h={change} />

        {/* Price block */}
        <div className="bg-surface-raised border border-surface-border rounded-xl p-4">
          <p className="text-ink-muted text-xs mb-1">Current Price</p>
          <p className="text-ink-primary text-3xl font-bold font-mono">
            {stock.price !== null ? formatUsd(stock.price) : '—'}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className={`text-sm font-mono font-semibold ${isPositive ? 'text-gain' : 'text-loss'}`}>
              {change !== null ? (
                <>{isPositive ? '▲' : '▼'} {formatChange(change)} (24h)</>
              ) : '—'}
            </span>
            <span className="text-ink-muted text-xs">· {chainLabel}</span>
          </div>
        </div>

        {/* Meta */}
        <div className="space-y-2">
          {[
            { label: 'Sector', value: stock.sector },
            { label: 'Chain', value: chainLabel },
            { label: 'Contract', value: `${stock.contract.slice(0, 8)}…${stock.contract.slice(-6)}` },
          ].map(({ label, value }) => (
            <div key={label} className="flex items-center justify-between text-sm">
              <span className="text-ink-muted">{label}</span>
              <span className="text-ink-secondary font-mono text-xs">{value}</span>
            </div>
          ))}
        </div>

        {/* CTA */}
        <div className="grid grid-cols-2 gap-3">
          <a
            href={uniswapBuyUrl(stock.contract, stock.chain)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 bg-gain hover:bg-gain/90 text-white font-medium py-3 rounded-xl transition-all text-sm"
          >
            ▲ Buy {stock.symbol}
          </a>
          <a
            href={uniswapSellUrl(stock.contract, stock.chain)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 bg-loss hover:bg-loss/80 text-white font-bold py-3 rounded-xl transition-all text-sm"
          >
            ▼ Sell {stock.symbol}
          </a>
        </div>

        <p className="text-ink-muted text-xs text-center">Trades execute on Uniswap — connect your wallet there.</p>
      </div>
    </div>
  )
}

function SkeletonRows() {
  return (
    <div className="divide-y divide-surface-border">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="grid grid-cols-[2fr_88px_1fr_1fr_1fr_120px] px-5 py-3.5 gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-surface-raised animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-4 w-10 bg-surface-raised rounded animate-pulse" />
              <div className="h-3 w-20 bg-surface-raised rounded animate-pulse" />
            </div>
          </div>
          <div className="hidden sm:flex items-center">
            <div className="w-[88px] h-9 bg-surface-raised rounded animate-pulse" />
          </div>
          <div className="flex items-center justify-end">
            <div className="h-4 w-20 bg-surface-raised rounded animate-pulse" />
          </div>
          <div className="flex items-center justify-end">
            <div className="h-4 w-14 bg-surface-raised rounded animate-pulse" />
          </div>
          <div className="hidden sm:flex items-center justify-end">
            <div className="h-4 w-16 bg-surface-raised rounded animate-pulse" />
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <div className="h-6 w-10 bg-surface-raised rounded animate-pulse" />
            <div className="h-6 w-10 bg-surface-raised rounded animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  )
}

function RefreshIcon({ spin }: { spin: boolean }) {
  return (
    <svg
      width="12" height="12" viewBox="0 0 12 12" fill="none"
      className={spin ? 'animate-spin' : ''}
    >
      <path d="M10.5 6A4.5 4.5 0 1 1 6 1.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
      <path d="M6 1.5L8 3.5M6 1.5L8 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
    </svg>
  )
}

function sectorStyle(sector: string): string {
  const map: Record<string, string> = {
    'xStocks': 'border-primary/25 text-primary bg-primary-muted',
    'Crypto': 'border-secondary/25 text-secondary bg-secondary-muted',
    'DeFi': 'border-secondary/25 text-secondary bg-secondary-muted',
    'Stablecoin': 'border-gain/25 text-gain bg-gain-muted',
    'Store of Value': 'border-warning/25 text-warning bg-warning-muted',
    'Layer 1': 'border-secondary/25 text-secondary bg-secondary-muted',
    'Oracle': 'border-primary/25 text-primary bg-primary-muted',
    'Liquid Staking': 'border-primary/25 text-primary bg-primary-muted',
  }
  return map[sector] ?? 'border-surface-border text-ink-secondary bg-surface-muted'
}
