import { useState, useEffect, useCallback } from 'react'
import { fetchPortfolioAllChains, fetchStocks, formatUsd, formatBalance } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { useUI } from '../contexts/UIContext'
import { getEvmAddress } from '../lib/wallets'
import { chainLabel, TARGET_TRADE_CHAIN } from '../lib/chains'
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
  bridgeableCount: number
  onBridge: (action: DepositAction) => void
}

export default function WalletPage({
  onDeposit, pendingDeposits, bridgeableCount, onBridge,
}: WalletPageProps) {
  const { user, wallets } = useAuth()
  const { openStock } = useUI()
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
  const { items: bridgeProgressItems, isActive: bridgeInProgress, destUsdcBalance } = useBridgeProgress(evmAddress)

  const DUST_USD = 0.01

  const loadPortfolio = useCallback(async () => {
    if (!evmAddress) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchPortfolioAllChains(evmAddress)
      setPortfolio(data.portfolio)
      setTotalUsd(data.totalUsd)
      setLastRefresh(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your portfolio')
    } finally {
      setLoading(false)
    }
  }, [evmAddress])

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
            All chains · normalized to USD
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

      {error && (
        <div className="bg-loss-muted border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <BridgeInProgressBanner items={bridgeProgressItems} destUsdcBalance={destUsdcBalance} />

      <PendingDeposits actions={pendingDeposits} onBridge={onBridge} />

      <CrossChainHoldingsBanner
        holdings={sorted}
        pendingCount={bridgeableCount}
        bridgeInProgress={bridgeInProgress}
        onBridge={onBridge}
      />

      <BscWithdrawBridgeBanner
        holdings={sorted}
        pendingCount={bridgeableCount}
        bridgeInProgress={bridgeInProgress}
        onBridge={onBridge}
      />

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
                  chain={String(token.chain ?? 'bsc-mainnet')}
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
            <div className="text-4xl mb-3">📊</div>
            <h2 className="text-ink-primary font-bold text-lg">Your portfolio is empty</h2>
            <p className="text-ink-secondary text-sm mt-1 max-w-sm mx-auto">
              Deposit USDC on Ethereum to trade stocks — or use Base, BNB Chain, and more (bridge to Ethereum).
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

function BscWithdrawBridgeBanner({
  holdings, pendingCount, bridgeInProgress, onBridge,
}: {
  holdings: PortfolioItem[]
  pendingCount: number
  bridgeInProgress: boolean
  onBridge: (action: DepositAction) => void
}) {
  if (pendingCount > 0 || bridgeInProgress) return null

  const stable = holdings.find(h => {
    const sym = String(h.symbol ?? '').toUpperCase()
    const chain = String(h.chain ?? '')
    return chain === 'bsc-mainnet'
      && (sym === 'USDC' || sym === 'USDT')
      && parseFloat(String(h.balance ?? 0)) > 0
  })
  if (!stable) return null

  const sym = String(stable.symbol ?? 'USDC')
  const amount = String(stable.balance ?? '0')

  return (
    <div className="card overflow-hidden border-amber-500/25">
      <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-ink-primary text-sm font-medium">
            {amount} {sym} on BNB Chain
          </p>
          <p className="text-ink-muted text-xs mt-0.5">
            BNB Chain signing is limited — bridge to Ethereum to trade or withdraw (gas sponsored).
          </p>
        </div>
        <button
          type="button"
          onClick={() => onBridge({
            id: 0,
            evmAddress: '',
            sourceChain: 'bsc-mainnet',
            destChain: TARGET_TRADE_CHAIN,
            symbol: sym,
            amount,
            amountRaw: null,
            txId: null,
            actionType: 'bridge',
            status: 'ready',
            bridgeUrl: null,
            message: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })}
          className="text-center text-xs font-semibold px-4 py-2 rounded-xl bg-neon-cyan text-[#04121A] shadow-glow hover:brightness-110 transition-all shrink-0"
        >
          Bridge to Ethereum
        </button>
      </div>
    </div>
  )
}

function CrossChainHoldingsBanner({
  holdings, pendingCount, bridgeInProgress, onBridge,
}: {
  holdings: PortfolioItem[]
  pendingCount: number
  bridgeInProgress: boolean
  onBridge: (action: DepositAction) => void
}) {
  if (pendingCount > 0 || bridgeInProgress) return null

  const stable = holdings.find(h => {
    const sym = String(h.symbol ?? '').toUpperCase()
    const chain = String(h.chain ?? '')
    return chain !== TARGET_TRADE_CHAIN
      && chain !== 'bsc-mainnet'
      && (sym === 'USDC' || sym === 'USDT')
      && parseFloat(String(h.balance ?? 0)) > 0
  })
  if (!stable) return null

  const sym = String(stable.symbol ?? 'USDC')
  const chain = String(stable.chain ?? 'base-mainnet')
  const amount = String(stable.balance ?? '0')

  return (
    <div className="card overflow-hidden border-primary/20">
      <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-ink-primary text-sm font-medium">
            {amount} {sym} on {chainLabel(chain)}
          </p>
          <p className="text-ink-muted text-xs mt-0.5">
            Bridge to Ethereum to trade stocks — takes a few minutes after signing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onBridge({
            id: 0,
            evmAddress: '',
            sourceChain: chain,
            destChain: TARGET_TRADE_CHAIN,
            symbol: sym,
            amount,
            amountRaw: null,
            txId: null,
            actionType: 'bridge',
            status: 'ready',
            bridgeUrl: null,
            message: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })}
          className="text-center text-xs font-semibold px-4 py-2 rounded-xl bg-neon-cyan text-[#04121A] shadow-glow hover:brightness-110 transition-all shrink-0"
        >
          Bridge now
        </button>
      </div>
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
  const onChainNote = isShares && onChainTokenBalance
    && parseFloat(onChainTokenBalance) > 0
    && parseFloat(onChainTokenBalance) < 0.01
    ? ` · ${formatBalance(onChainTokenBalance, 8)} on-chain`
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
