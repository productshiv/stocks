import { useState, useEffect, lazy, Suspense } from 'react'
import { useNavigate } from '../contexts/UIContext'
import AssetIcon from '../components/AssetIcon'
import PriceChart from '../components/PriceChart'
import { fetchStockDetail, formatUsd } from '../lib/api'
import { getAssetLabel } from '../lib/logos'
import { tokenColor, formatChange, chainLabel } from '../lib/assets'
import type { Stock, StockDetail } from '../types'

const SwapModal = lazy(() => import('../components/SwapModal'))

interface StockDetailPageProps {
  stock: Stock
}

export default function StockDetailPage({ stock }: StockDetailPageProps) {
  const { goBack } = useNavigate()
  const [detail, setDetail] = useState<StockDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [swap, setSwap] = useState<'buy' | 'sell' | null>(null)

  const change = stock.change24h
  const isPositive = change !== null && change >= 0
  const color = tokenColor(stock.symbol)

  useEffect(() => {
    setLoading(true)
    fetchStockDetail(stock.symbol)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false))
  }, [stock.symbol])

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6">
      <button
        type="button"
        onClick={goBack}
        className="flex items-center gap-2 text-ink-muted hover:text-ink-primary text-sm transition-colors mb-6"
      >
        ← Back to markets
      </button>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="space-y-6 min-w-0">
          <div className="card p-6 space-y-6">
            <div className="flex items-start gap-4">
              <AssetIcon symbol={stock.symbol} size={56} fallbackColor={color} variant="transparent" />
              <div className="flex-1 min-w-0">
                <h1 className="text-h2 font-bold font-display text-ink-primary">{getAssetLabel(stock.symbol)}</h1>
                <p className="text-ink-secondary text-sm mt-0.5">{stock.symbol} · {chainLabel(stock.chain)}</p>
                <div className="flex flex-wrap items-baseline gap-3 mt-3">
                  <p className="text-3xl font-bold font-display tabular-nums">
                    {stock.price !== null ? formatUsd(stock.price) : '—'}
                  </p>
                  {change !== null && (
                    <span className={`text-sm font-mono font-semibold px-2 py-0.5 rounded-lg ${
                      isPositive ? 'text-gain bg-gain-muted' : 'text-loss bg-loss-muted'
                    }`}>
                      {isPositive ? '▲' : '▼'} {formatChange(change)} (24h)
                    </span>
                  )}
                </div>
              </div>
            </div>

            <PriceChart symbol={stock.symbol} sector={stock.sector} change24h={change} />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div className="card p-6 space-y-4">
              <h2 className="text-ink-primary font-semibold font-display">About</h2>
              {loading ? (
                <div className="space-y-2">
                  <div className="h-4 bg-surface-raised rounded animate-pulse" />
                  <div className="h-4 bg-surface-raised rounded animate-pulse w-5/6" />
                </div>
              ) : detail?.summary ? (
                <p className="text-ink-secondary text-sm leading-relaxed">{detail.summary}</p>
              ) : (
                <p className="text-ink-muted text-sm">Company profile unavailable for this asset.</p>
              )}
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {detail?.sector && (
                  <>
                    <dt className="text-ink-muted">Sector</dt>
                    <dd className="text-ink-secondary">{detail.sector}</dd>
                  </>
                )}
                {detail?.industry && (
                  <>
                    <dt className="text-ink-muted">Industry</dt>
                    <dd className="text-ink-secondary">{detail.industry}</dd>
                  </>
                )}
                {detail?.employees != null && (
                  <>
                    <dt className="text-ink-muted">Employees</dt>
                    <dd className="text-ink-secondary">{detail.employees.toLocaleString()}</dd>
                  </>
                )}
                <dt className="text-ink-muted">Contract</dt>
                <dd className="text-ink-secondary font-mono text-xs break-all">{stock.contract}</dd>
              </dl>
              {detail?.website && (
                <a
                  href={detail.website.startsWith('http') ? detail.website : `https://${detail.website}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary text-sm hover:underline inline-block"
                >
                  {detail.website.replace(/^https?:\/\//, '')} ↗
                </a>
              )}
            </div>

            <div className="card p-6 space-y-4">
              <h2 className="text-ink-primary font-semibold font-display">Latest news</h2>
              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map(i => <div key={i} className="h-12 bg-surface-raised rounded animate-pulse" />)}
                </div>
              ) : detail?.news?.length ? (
                <ul className="space-y-3">
                  {detail.news.map((item, i) => (
                    <li key={i} className="border-b border-hairline last:border-0 pb-3 last:pb-0">
                      <a
                        href={item.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-ink-primary text-sm font-medium hover:text-primary leading-snug block"
                      >
                        {item.title}
                      </a>
                      <p className="text-ink-muted text-xs mt-1">
                        {item.publisher}
                        {item.publishedAt && ` · ${new Date(item.publishedAt).toLocaleDateString()}`}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink-muted text-sm">No recent headlines found.</p>
              )}
            </div>
          </div>
        </div>

        <aside className="lg:sticky lg:top-[4.5rem] space-y-4">
          <div className="card p-5 space-y-4">
            <div className="flex items-center gap-3">
              <AssetIcon symbol={stock.symbol} size={40} fallbackColor={color} variant="transparent" />
              <div className="min-w-0">
                <p className="text-ink-primary font-semibold font-display truncate">{getAssetLabel(stock.symbol)}</p>
                <p className="text-ink-muted text-xs">{stock.symbol}</p>
              </div>
            </div>

            <div className="rounded-xl bg-surface-raised border border-hairline p-4">
              <p className="text-ink-muted text-xs">Market price</p>
              <p className="text-2xl font-bold font-display tabular-nums mt-1">
                {stock.price !== null ? formatUsd(stock.price) : '—'}
              </p>
              {change !== null && (
                <p className={`text-sm font-mono mt-1 ${isPositive ? 'text-gain' : 'text-loss'}`}>
                  {isPositive ? '▲' : '▼'} {formatChange(change)} (24h)
                </p>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setSwap('buy')}
                className="w-full py-3 rounded-xl bg-gain text-[#04140C] font-semibold text-sm shadow-glow-gain hover:brightness-110 transition-all"
              >
                Buy {getAssetLabel(stock.symbol)}
              </button>
              <button
                type="button"
                onClick={() => setSwap('sell')}
                className="w-full py-3 rounded-xl bg-loss/15 text-loss border border-loss/30 font-semibold text-sm hover:bg-loss/25 transition-all"
              >
                Sell {getAssetLabel(stock.symbol)}
              </button>
            </div>

            <p className="text-ink-muted text-xs leading-relaxed">
              Trades settle on {chainLabel(stock.chain)} via USDC.
            </p>
          </div>
        </aside>
      </div>

      {swap && (
        <Suspense fallback={null}>
          <SwapModal stock={stock} side={swap} onClose={() => setSwap(null)} />
        </Suspense>
      )}
    </div>
  )
}
