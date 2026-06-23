import { useState, useEffect, useCallback } from 'react'
import { fetchPortfolio, formatUsd, formatBalance, shortAddress } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import type { PortfolioItem } from '../types'

const CHAINS = [
  { id: 'ethereum-mainnet', label: 'Ethereum', symbol: 'ETH' },
  { id: 'base-mainnet', label: 'Base', symbol: 'ETH' },
  { id: 'polygon-mainnet', label: 'Polygon', symbol: 'MATIC' },
  { id: 'arb-one-mainnet', label: 'Arbitrum', symbol: 'ETH' },
  { id: 'bsc-mainnet', label: 'BNB Chain', symbol: 'BNB' },
]

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string }) => Promise<string[]>
      isMetaMask?: boolean
    }
  }
}

export default function WalletPage({ onDeposit }: { onDeposit: () => void }) {
  const { user, wallets } = useAuth()
  const [address, setAddress] = useState('')
  const [inputAddress, setInputAddress] = useState('')
  const [chain, setChain] = useState('ethereum-mainnet')
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([])
  const [totalUsd, setTotalUsd] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)

  // Auto-populate with provisioned wallet when user is signed in
  useEffect(() => {
    if (user && wallets.length > 0 && !address) {
      const w = wallets.find(w => w.chain === chain) ?? wallets[0]
      setAddress(w.address)
      setInputAddress(w.address)
    }
  }, [user, wallets])

  const loadPortfolio = useCallback(async (addr: string, ch: string) => {
    if (!addr) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchPortfolio(addr, ch)
      setPortfolio(data.portfolio)
      setTotalUsd(data.totalUsd)
      setLastRefresh(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load portfolio')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (address) loadPortfolio(address, chain)
  }, [address, chain, loadPortfolio])

  async function connectMetaMask() {
    if (!window.ethereum) {
      setError('MetaMask not detected. Install it or enter your address manually.')
      return
    }
    try {
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' })
      if (accounts[0]) {
        setAddress(accounts[0])
        setInputAddress(accounts[0])
      }
    } catch {
      setError('MetaMask connection rejected.')
    }
  }

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = inputAddress.trim()
    if (!trimmed) return
    setAddress(trimmed)
  }

  const nativeToken = portfolio.find(t => !t.tokenAddress)
  const tokens = portfolio
    .filter(t => t.tokenAddress && parseFloat(String(t.balance)) > 0)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))

  const currentChain = CHAINS.find(c => c.id === chain)

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-5">

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-ink-primary font-bold text-xl">Portfolio</h1>
          <p className="text-ink-muted text-sm mt-0.5">
            {user ? `Viewing wallet for ${user.name}` : 'Connect a wallet to view holdings'}
          </p>
        </div>
        {user && (
          <button
            onClick={onDeposit}
            className="flex items-center gap-1.5 bg-gain hover:bg-gain/80 text-bg font-semibold text-sm px-4 py-2 rounded-lg transition-all flex-shrink-0"
          >
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path d="M6.5 1v8M6.5 9l-3-3M6.5 9l3-3M1 12h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Deposit
          </button>
        )}
      </div>

      {/* Connect / address bar */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {/* MetaMask button */}
          <button
            onClick={connectMetaMask}
            className="flex items-center gap-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/25 text-sm font-semibold px-3 py-1.5 rounded-lg transition-all"
          >
            <span>🦊</span> MetaMask
          </button>

          {user && wallets.length > 0 && (
            <button
              onClick={() => {
                const w = wallets.find(ww => ww.chain === chain) ?? wallets[0]
                setAddress(w.address)
                setInputAddress(w.address)
              }}
              className="flex items-center gap-2 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/25 text-sm font-semibold px-3 py-1.5 rounded-lg transition-all"
            >
              My Wallet
            </button>
          )}

          <span className="text-ink-muted text-sm hidden sm:block">or</span>

          <form onSubmit={handleManualSubmit} className="flex gap-2 flex-1 min-w-[240px]">
            <input
              type="text"
              placeholder="Paste any address (0x…)"
              value={inputAddress}
              onChange={e => setInputAddress(e.target.value)}
              className="flex-1 bg-surface-raised border border-surface-border rounded-lg px-3 py-1.5 text-sm text-ink-primary placeholder-ink-muted focus:outline-none focus:border-accent/60 transition-colors"
            />
            <button
              type="submit"
              className="bg-accent hover:bg-accent-hover text-white text-sm font-semibold px-4 py-1.5 rounded-lg transition-all whitespace-nowrap"
            >
              Load
            </button>
          </form>
        </div>

        {/* Chain selector */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-ink-muted text-xs">Chain:</span>
          {CHAINS.map(c => (
            <button
              key={c.id}
              onClick={() => setChain(c.id)}
              className={`text-xs px-3 py-1 rounded-full border font-medium transition-all ${
                chain === c.id
                  ? 'bg-accent/15 border-accent/40 text-accent'
                  : 'border-surface-border text-ink-muted hover:border-surface-hover hover:text-ink-secondary'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-loss/5 border border-loss/20 text-loss rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Portfolio summary */}
      {address ? (
        <>
          {/* Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="stat-card">
              <p className="text-ink-muted text-xs uppercase tracking-wider mb-1">Wallet</p>
              <p className="text-ink-primary font-mono text-sm font-semibold">{shortAddress(address)}</p>
              <p className="text-ink-muted text-xs mt-0.5">{currentChain?.label}</p>
            </div>
            <div className="stat-card">
              <p className="text-ink-muted text-xs uppercase tracking-wider mb-1">Total Value</p>
              {loading ? (
                <div className="h-7 w-24 bg-surface-raised rounded animate-pulse" />
              ) : (
                <p className="text-ink-primary text-2xl font-bold font-mono">{formatUsd(totalUsd)}</p>
              )}
            </div>
            <div className="stat-card">
              <p className="text-ink-muted text-xs uppercase tracking-wider mb-1">Native Balance</p>
              {loading ? (
                <div className="h-7 w-24 bg-surface-raised rounded animate-pulse" />
              ) : (
                <p className="text-ink-primary text-2xl font-bold font-mono">
                  {nativeToken ? formatBalance(nativeToken.balance, 4) : '0'}
                  <span className="text-ink-muted text-base font-normal ml-1.5">
                    {currentChain?.symbol ?? 'ETH'}
                  </span>
                </p>
              )}
            </div>
          </div>

          {/* Holdings */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-surface-border bg-surface-raised/40">
              <h2 className="text-ink-primary font-semibold text-sm">Holdings</h2>
              <div className="flex items-center gap-3 text-xs text-ink-muted">
                {lastRefresh && <span>{lastRefresh.toLocaleTimeString()}</span>}
                <button
                  onClick={() => loadPortfolio(address, chain)}
                  disabled={loading}
                  className="text-accent hover:text-accent-hover transition-colors disabled:opacity-40"
                >
                  {loading ? 'Loading…' : '↻ Refresh'}
                </button>
              </div>
            </div>

            {/* Column headers */}
            <div className="grid grid-cols-[2fr_1fr_1fr_1fr] px-5 py-2 border-b border-surface-border/50 bg-surface-raised/20">
              <span className="text-ink-muted text-xs uppercase tracking-wider">Token</span>
              <span className="text-ink-muted text-xs uppercase tracking-wider text-right hidden sm:block">Balance</span>
              <span className="text-ink-muted text-xs uppercase tracking-wider text-right hidden md:block">Price</span>
              <span className="text-ink-muted text-xs uppercase tracking-wider text-right">Value</span>
            </div>

            {loading ? (
              <div className="divide-y divide-surface-border">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className="flex items-center gap-4 px-5 py-4">
                    <div className="w-9 h-9 rounded-full bg-surface-raised animate-pulse" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-4 w-16 bg-surface-raised rounded animate-pulse" />
                      <div className="h-3 w-28 bg-surface-raised rounded animate-pulse" />
                    </div>
                    <div className="h-4 w-16 bg-surface-raised rounded animate-pulse" />
                  </div>
                ))}
              </div>
            ) : tokens.length === 0 && !nativeToken ? (
              <div className="px-5 py-16 text-center">
                <p className="text-2xl mb-2">🪙</p>
                <p className="text-ink-muted">No tokens found on {currentChain?.label}</p>
              </div>
            ) : (
              <div className="divide-y divide-surface-border">
                {nativeToken && parseFloat(String(nativeToken.balance)) > 0 && (
                  <HoldingRow
                    symbol={currentChain?.symbol ?? 'ETH'}
                    name="Native Currency"
                    balance={nativeToken.balance}
                    priceUsd={nativeToken.priceUsd}
                    valueUsd={nativeToken.valueUsd}
                    isNative
                  />
                )}
                {tokens.map((token, i) => (
                  <HoldingRow
                    key={String(token.tokenAddress ?? i)}
                    symbol={String(token.symbol ?? '???')}
                    name={String(token.name ?? '')}
                    balance={token.balance}
                    priceUsd={token.priceUsd}
                    valueUsd={token.valueUsd}
                    contractAddress={String(token.tokenAddress ?? '')}
                    chain={chain}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="card py-20 text-center">
          <div className="text-4xl mb-3">💼</div>
          <p className="text-ink-primary font-semibold text-lg">No wallet connected</p>
          <p className="text-ink-muted text-sm mt-1">Connect MetaMask or paste an address above to view your portfolio</p>
          {!user && (
            <p className="text-ink-muted text-xs mt-3">
              Sign in with Google to get a provisioned wallet automatically
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function HoldingRow({
  symbol, name, balance, priceUsd, valueUsd, isNative = false, contractAddress, chain,
}: {
  symbol: string
  name: string
  balance: string | number
  priceUsd: number | null
  valueUsd: number | null
  isNative?: boolean
  contractAddress?: string
  chain?: string
}) {
  return (
    <div className="grid grid-cols-[2fr_1fr_1fr_1fr] items-center px-5 py-3.5 hover:bg-surface-hover/40 transition-all">
      {/* Token */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-full bg-surface-raised border border-surface-border flex items-center justify-center text-xs font-bold text-ink-secondary flex-shrink-0">
          {symbol.slice(0, 2)}
        </div>
        <div className="min-w-0">
          <p className="text-ink-primary font-semibold text-sm">{symbol}</p>
          <p className="text-ink-muted text-xs truncate">{isNative ? 'Native' : name}</p>
        </div>
      </div>

      {/* Balance */}
      <div className="text-right hidden sm:block">
        <p className="text-ink-primary text-sm font-mono">{formatBalance(balance, 4)}</p>
        <p className="text-ink-muted text-xs">{symbol}</p>
      </div>

      {/* Price */}
      <div className="text-right hidden md:block">
        <p className="text-ink-secondary text-sm font-mono">{priceUsd !== null ? formatUsd(priceUsd) : '—'}</p>
      </div>

      {/* Value + trade */}
      <div className="flex items-center justify-end gap-3">
        <div className="text-right">
          <p className="text-ink-primary font-semibold text-sm font-mono">
            {valueUsd !== null ? formatUsd(valueUsd) : '—'}
          </p>
        </div>
        {contractAddress && chain && (
          <a
            href={`https://app.uniswap.org/swap?inputCurrency=${contractAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-accent hover:text-accent-hover transition-colors flex-shrink-0 hidden sm:block"
          >
            Trade ↗
          </a>
        )}
      </div>
    </div>
  )
}
