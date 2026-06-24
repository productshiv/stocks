import { useState, useEffect, useCallback } from 'react'
import { fetchPortfolio, fetchStocks, formatUsd, formatBalance, uniswapBuyUrl } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import AssetIcon from '../components/AssetIcon'
import { getAssetLabel } from '../lib/logos'
import type { PortfolioItem, Stock } from '../types'

export default function WalletPage({ onDeposit }: { onDeposit: () => void }) {
  const { user, wallets } = useAuth()
  const address = wallets[0]?.address ?? ''

  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([])
  const [totalUsd, setTotalUsd] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [picks, setPicks] = useState<Stock[]>([])

  const loadPortfolio = useCallback(async () => {
    if (!address) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchPortfolio(address, 'ethereum-mainnet')
      setPortfolio(data.portfolio)
      setTotalUsd(data.totalUsd)
      setLastRefresh(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your portfolio')
    } finally {
      setLoading(false)
    }
  }, [address])

  useEffect(() => {
    if (address) void loadPortfolio()
  }, [address, loadPortfolio])

  // Load stock picks for empty-state quick buy
  useEffect(() => {
    fetchStocks()
      .then(data => setPicks(data.stocks.filter(s => s.sector === 'xStocks').slice(0, 6)))
      .catch(() => {})
  }, [])

  const nativeToken = portfolio.find(t => !t.tokenAddress && parseFloat(String(t.balance ?? 0)) > 0)
  const tokens = portfolio
    .filter(t => t.tokenAddress && parseFloat(String(t.balance ?? 0)) > 0)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))

  const isEmpty = !loading && !nativeToken && tokens.length === 0

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header + total */}
      <div className="card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-ink-muted text-sm">
            {user ? `${user.name.split(' ')[0]}'s portfolio` : 'Your portfolio'}
          </p>
          {loading ? (
            <div className="h-10 w-40 bg-surface-raised rounded animate-pulse mt-1" />
          ) : (
            <p className="text-4xl font-bold text-ink-primary font-display tabular-nums mt-1">
              {formatUsd(totalUsd)}
            </p>
          )}
          {lastRefresh && !loading && (
            <p className="text-ink-muted text-xs mt-1">Updated {lastRefresh.toLocaleTimeString()}</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void loadPortfolio()}
            disabled={loading}
            className="btn-ghost border border-hairline disabled:opacity-40"
          >
            {loading ? 'Refreshing…' : '↻ Refresh'}
          </button>
          <button
            onClick={onDeposit}
            className="bg-gain hover:bg-gain/90 text-[#04140C] font-semibold text-sm px-5 py-2.5 rounded-xl transition-all shadow-glow-gain"
          >
            Add Money
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Holdings */}
      {!isEmpty && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3 border-b border-surface-border bg-surface-raised/40">
            <h2 className="text-ink-primary font-semibold text-sm">Your holdings</h2>
          </div>

          {loading ? (
            <div className="divide-y divide-surface-border">
              {[1, 2, 3].map(i => (
                <div key={i} className="flex items-center gap-4 px-5 py-4">
                  <div className="w-9 h-9 rounded-full bg-surface-raised animate-pulse" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-4 w-20 bg-surface-raised rounded animate-pulse" />
                    <div className="h-3 w-28 bg-surface-raised rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-surface-border">
              {nativeToken && parseFloat(String(nativeToken.balance)) > 0 && (
                <HoldingRow
                  symbol="ETH"
                  balance={nativeToken.balance}
                  priceUsd={nativeToken.priceUsd}
                  valueUsd={nativeToken.valueUsd}
                />
              )}
              {tokens.map((token, i) => (
                <HoldingRow
                  key={String(token.tokenAddress ?? i)}
                  symbol={String(token.symbol ?? '???')}
                  balance={token.balance}
                  priceUsd={token.priceUsd}
                  valueUsd={token.valueUsd}
                  contractAddress={String(token.tokenAddress ?? '')}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Empty state — quick buy picks */}
      {isEmpty && (
        <div className="space-y-4">
          <div className="text-center py-6">
            <div className="text-4xl mb-3">📊</div>
            <h2 className="text-ink-primary font-bold text-lg">Your portfolio is empty</h2>
            <p className="text-ink-secondary text-sm mt-1 max-w-sm mx-auto">
              Add money to get started, or jump straight into a stock below.
            </p>
            <button
              onClick={onDeposit}
              className="mt-4 bg-neon-cyan text-[#04121A] font-semibold px-6 py-2.5 rounded-xl transition-all text-sm shadow-glow hover:brightness-110"
            >
              Add Money
            </button>
          </div>

          <div>
            <h3 className="text-ink-secondary text-xs font-medium uppercase tracking-wider mb-3 px-1">
              Popular stocks to get started
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {picks.map(stock => (
                <QuickBuyCard key={stock.contract} stock={stock} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function HoldingRow({
  symbol, balance, priceUsd, valueUsd, contractAddress,
}: {
  symbol: string
  balance: string | number
  priceUsd: number | null
  valueUsd: number | null
  contractAddress?: string
}) {
  return (
    <div className="flex items-center gap-4 px-5 py-4 hover:bg-surface-hover/40 transition-all">
      <AssetIcon symbol={symbol} size={40} />
      <div className="flex-1 min-w-0">
        <p className="text-ink-primary font-semibold text-sm">{getAssetLabel(symbol) || symbol}</p>
        <p className="text-ink-muted text-xs">{formatBalance(balance, 4)} {symbol}</p>
      </div>
      <div className="text-right hidden sm:block">
        <p className="text-ink-secondary text-sm font-mono">{priceUsd !== null ? formatUsd(priceUsd) : '—'}</p>
      </div>
      <div className="text-right min-w-[72px]">
        <p className="text-ink-primary font-semibold text-sm font-mono">
          {valueUsd !== null ? formatUsd(valueUsd) : '—'}
        </p>
      </div>
      {contractAddress && (
        <a
          href={uniswapBuyUrl(contractAddress, 'ethereum-mainnet')}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-accent hover:text-accent-hover transition-colors flex-shrink-0"
        >
          Trade ↗
        </a>
      )}
    </div>
  )
}

function QuickBuyCard({ stock }: { stock: Stock }) {
  return (
    <div className="card p-4 flex items-center gap-3 hover:border-accent/30 transition-all group">
      <AssetIcon symbol={stock.symbol} size={44} />
      <div className="flex-1 min-w-0">
        <p className="text-ink-primary font-semibold text-sm">{getAssetLabel(stock.symbol)}</p>
        <p className="text-ink-muted text-xs">{stock.symbol.replace('x', '')}</p>
        {stock.price !== null && (
          <p className="text-ink-secondary text-sm font-mono mt-0.5">{formatUsd(stock.price)}</p>
        )}
      </div>
      <a
        href={uniswapBuyUrl(stock.contract, stock.chain)}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs bg-gain-muted hover:bg-gain/10 text-gain border border-gain/20 px-3 py-1.5 rounded-lg font-medium transition-all flex-shrink-0"
      >
        Buy
      </a>
    </div>
  )
}
