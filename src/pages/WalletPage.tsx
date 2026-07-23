import { useState, useEffect, useCallback } from 'react'
import { fetchPortfolio, fetchStocks, formatUsd, formatBalance } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { useUI } from '../contexts/UIContext'
import { getEvmAddress } from '../lib/wallets'
import { chainLabel } from '../lib/chains'
import { useAppConfig } from '../contexts/ConfigContext'
import { CHAIN_LOGOS } from '../lib/logos'
import AssetIcon from '../components/AssetIcon'
import PendingDeposits from '../components/PendingDeposits'
import BridgeInProgressBanner from '../components/BridgeInProgressBanner'
import WithdrawModal from '../components/WithdrawModal'
import { getAssetLabel } from '../lib/logos'
import { DEPOSIT_REFRESH_EVENT, BRIDGE_PROGRESS_EVENT, dispatchDepositRefresh } from '../lib/depositEvents'
import { useBridgeProgress } from '../hooks/useBridgeProgress'
import type { PortfolioItem, Stock, DepositAction } from '../types'

interface WalletPageProps {
  onDeposit: () => void
  pendingDeposits: DepositAction[]
  onBridge: (action: DepositAction) => void
}

export default function WalletPage({
  onDeposit, pendingDeposits, onBridge,
}: WalletPageProps) {
  const { user, wallets, walletBackup, backupCurrentWallet, backupStatus, backupError, walletIsBackedUp } = useAuth()
  const { openStock } = useUI()
  const { activeChain } = useAppConfig()
  const evmAddress = getEvmAddress(wallets)

  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([])
  const [totalUsd, setTotalUsd] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [picks, setPicks] = useState<Stock[]>([])
  const [allStocks, setAllStocks] = useState<Stock[]>([])
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [hideDust, setHideDust] = useState(false)
  const { items: bridgeProgressItems, destUsdcBalance } = useBridgeProgress(evmAddress)

  const DUST_USD = 0.01

  const loadPortfolio = useCallback(async () => {
    if (!evmAddress) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchPortfolio(evmAddress, activeChain)
      setPortfolio(data.portfolio)
      setTotalUsd(data.totalUsd)
      setLastRefresh(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your portfolio')
    } finally {
      setLoading(false)
    }
  }, [evmAddress, activeChain])

  useEffect(() => {
    if (evmAddress) void loadPortfolio()
  }, [evmAddress, loadPortfolio])

  useEffect(() => {
    const onRefresh = () => { void loadPortfolio() }
    window.addEventListener(DEPOSIT_REFRESH_EVENT, onRefresh)
    window.addEventListener(BRIDGE_PROGRESS_EVENT, onRefresh)
    return () => {
      window.removeEventListener(DEPOSIT_REFRESH_EVENT, onRefresh)
      window.removeEventListener(BRIDGE_PROGRESS_EVENT, onRefresh)
    }
  }, [loadPortfolio])

  useEffect(() => {
    fetchStocks()
      .then(data => {
        setAllStocks(data.stocks)
        setPicks(data.stocks.filter(s => s.sector === 'xStocks').slice(0, 6))
      })
      .catch(() => {})
  }, [])

  const openTrade = useCallback((symbol: string) => {
    const stock = allStocks.find(s => s.symbol === symbol)
    if (stock) openStock(stock)
  }, [allStocks, openStock])

  const sorted = [...portfolio]
    .filter(t => {
      if (!hideDust) return true
      const value = t.valueUsd
      if (value == null) return true
      return value >= DUST_USD
    })
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
  const isEmpty = !loading && portfolio.length === 0
  const allDustHidden = !loading && portfolio.length > 0 && sorted.length === 0 && hideDust

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-ink-muted text-sm">
            {user ? `${user.name.split(' ')[0]}'s portfolio` : 'Your portfolio'}
          </p>
          <p className="text-ink-muted text-xs mt-0.5">
            {chainLabel(activeChain)} · normalized to USD
            {!loading && sorted.length > 0 && (
              <> · {sorted.length} token{sorted.length === 1 ? '' : 's'}</>
            )}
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
          {evmAddress && (
            <button
              onClick={() => setWithdrawOpen(true)}
              className="btn-ghost border border-hairline"
            >
              Withdraw
            </button>
          )}
          <button
            onClick={onDeposit}
            className="bg-gain hover:bg-gain/90 text-[#04140C] font-semibold text-sm px-5 py-2.5 rounded-xl transition-all shadow-glow-gain"
          >
            Add Money
          </button>
        </div>
      </div>

      {walletBackup && !walletIsBackedUp && (
        <div className="card px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-ink-primary text-sm font-medium">Back up this wallet to Google Drive</p>
            <p className="text-ink-muted text-xs mt-0.5">
              {backupStatus === 'done'
                ? 'Saved — this wallet is now your default on every device.'
                : backupStatus === 'error'
                  ? (backupError || 'Backup failed — try again.')
                  : 'Makes this the wallet your other devices restore. Safe & non-destructive.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => { void backupCurrentWallet() }}
            disabled={backupStatus === 'saving'}
            className="btn-ghost border border-hairline text-sm shrink-0 disabled:opacity-40"
          >
            {backupStatus === 'saving' ? 'Backing up…' : backupStatus === 'done' ? '✓ Backed up' : 'Back up wallet'}
          </button>
        </div>
      )}

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <BridgeInProgressBanner items={bridgeProgressItems} destUsdcBalance={destUsdcBalance} />

      <PendingDeposits actions={pendingDeposits} onBridge={onBridge} />

      {!isEmpty && !allDustHidden && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3 border-b border-surface-border bg-surface-raised/40 flex items-center justify-between gap-3">
            <h2 className="text-ink-primary font-semibold text-sm">Your holdings</h2>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-ink-muted text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideDust}
                  onChange={e => setHideDust(e.target.checked)}
                  className="rounded border-hairline"
                />
                Hide dust (&lt;$0.01)
              </label>
              {!loading && sorted.length > 0 && (
                <span className="text-ink-muted text-xs">{sorted.length} token{sorted.length === 1 ? '' : 's'}</span>
              )}
            </div>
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
              {sorted.map((token, i) => (
                <HoldingRow
                  key={`${token.chain}-${token.tokenAddress ?? 'native'}-${i}`}
                  symbol={String(token.symbol ?? '???')}
                  balance={token.balance}
                  balanceUnit={token.balanceUnit}
                  onChainTokenBalance={token.onChainTokenBalance}
                  priceUsd={token.priceUsd}
                  valueUsd={token.valueUsd}
                  chain={String(token.chain ?? activeChain)}
                  contractAddress={token.tokenAddress ? String(token.tokenAddress) : undefined}
                  onTrade={() => openTrade(String(token.symbol ?? ''))}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {allDustHidden && (
        <div className="card px-5 py-4 text-sm text-ink-secondary">
          All holdings are below $0.01 — uncheck &quot;Hide dust&quot; to see them.
        </div>
      )}

      {isEmpty && (
        <div className="space-y-4">
          <div className="text-center py-6">
            <div className="mx-auto mb-3 w-14 h-14 rounded-2xl bg-surface-muted border border-hairline flex items-center justify-center text-ink-secondary">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden>
                <path d="M5 20V12M11 20V8M17 20V14M23 20V10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </div>
            <h2 className="text-ink-primary font-bold text-lg">Your portfolio is empty</h2>
            <p className="text-ink-secondary text-sm mt-1 max-w-sm mx-auto">
              Deposit USDC on {chainLabel(activeChain)} to trade stocks — or use another network and bridge in-app.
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
                <QuickBuyCard key={stock.contract} stock={stock} onOpen={() => openStock(stock)} />
              ))}
            </div>
          </div>
        </div>
      )}

      {withdrawOpen && evmAddress && (
        <WithdrawModal
          evmAddress={evmAddress}
          onClose={() => setWithdrawOpen(false)}
          onBridge={onBridge}
          onSuccess={() => {
            void loadPortfolio()
            dispatchDepositRefresh()
          }}
        />
      )}
    </div>
  )
}

function HoldingRow({
  symbol, balance, balanceUnit, onChainTokenBalance, priceUsd, valueUsd, chain, contractAddress, onTrade,
}: {
  symbol: string
  balance: string | number
  balanceUnit?: 'shares' | 'tokens'
  onChainTokenBalance?: string
  priceUsd: number | null
  valueUsd: number | null
  chain: string
  contractAddress?: string
  onTrade?: () => void
}) {
  const chainLogo = CHAIN_LOGOS[chain]
  const isShares = balanceUnit === 'shares'
  const isNativeGas = ['BNB', 'ETH', 'POL', 'MATIC', 'MON', 'SOL'].includes(symbol.toUpperCase())
  const qtyDecimals = isShares ? 6 : isNativeGas ? 6 : 4
  const qtyLabel = isShares
    ? `${formatBalance(balance, 6)} shares`
    : `${formatBalance(balance, qtyDecimals)} ${symbol}`
  // Only show a separate on-chain figure when it meaningfully differs from the share
  // count (legacy micro-unit conversion). Merged xStock+Ondo rows keep them equal.
  const bal = parseFloat(String(balance))
  const onChain = onChainTokenBalance != null ? parseFloat(onChainTokenBalance) : NaN
  const onChainNote = isShares
    && Number.isFinite(bal) && Number.isFinite(onChain)
    && onChain > 0
    && Math.abs(bal - onChain) / Math.max(bal, onChain) > 0.02
    ? ` · ${formatBalance(onChainTokenBalance!, 8)} on-chain`
    : null

  return (
    <div className="flex items-center gap-4 px-5 py-4 hover:bg-surface-hover/40 transition-all">
      <AssetIcon symbol={symbol} size={40} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-ink-primary font-semibold text-sm">{getAssetLabel(symbol) || symbol}</p>
          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-surface-muted text-ink-muted border border-hairline">
            {chainLogo && <img src={chainLogo} alt="" className="w-3 h-3 rounded-full" />}
            {chainLabel(chain)}
          </span>
        </div>
        <p className="text-ink-muted text-xs">
          {qtyLabel}
          {onChainNote && <span className="text-ink-muted/80">{onChainNote}</span>}
        </p>
      </div>
      <div className="text-right hidden sm:block">
        <p className="text-ink-secondary text-sm font-mono">{priceUsd !== null ? formatUsd(priceUsd) : '—'}</p>
        {isShares && <p className="text-[10px] text-ink-muted">per share</p>}
      </div>
      <div className="text-right min-w-[72px]">
        <p className="text-ink-primary font-semibold text-sm font-mono">
          {valueUsd !== null ? formatUsd(valueUsd) : '—'}
        </p>
      </div>
      {contractAddress && onTrade && (
        <button
          type="button"
          onClick={onTrade}
          className="text-xs text-accent hover:text-accent-hover transition-colors flex-shrink-0"
        >
          Trade
        </button>
      )}
    </div>
  )
}

function QuickBuyCard({ stock, onOpen }: { stock: Stock; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card p-4 flex items-center gap-3 hover:border-accent/30 transition-all group text-left w-full"
    >
      <AssetIcon symbol={stock.symbol} size={44} />
      <div className="flex-1 min-w-0">
        <p className="text-ink-primary font-semibold text-sm">{getAssetLabel(stock.symbol)}</p>
        <p className="text-ink-muted text-xs">{stock.symbol.replace('x', '')}</p>
        {stock.price !== null && (
          <p className="text-ink-secondary text-sm font-mono mt-0.5">{formatUsd(stock.price)}</p>
        )}
      </div>
      <span className="text-xs bg-gain-muted text-gain border border-gain/20 px-3 py-1.5 rounded-lg font-medium flex-shrink-0">
        View
      </span>
    </button>
  )
}
