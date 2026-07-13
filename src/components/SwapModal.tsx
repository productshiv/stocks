import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useAppConfig } from '../contexts/ConfigContext'
import { decrypt } from '../lib/crypto'
import { fetchSwapQuote, executeSwap, formatUsd, formatBalance, warmWalletSession, fetchPortfolio } from '../lib/api'
import type { SwapQuoteResponse } from '../types'
import { getEvmAddress, getSolanaAddress } from '../lib/wallets'
import { getAssetLabel } from '../lib/logos'
import AssetIcon from './AssetIcon'
import { tokenColor } from '../lib/assets'
import { explorerTxUrl, TARGET_TRADE_CHAIN } from '../lib/chains'
import { schedulePortfolioRefresh } from '../lib/depositEvents'
import { isTokenizedStock } from '../lib/tokenizedStock'
import type { Stock } from '../types'

const BUY_PROGRESS = [
  'Verifying your password…',
  'Placing your order…',
  'Almost there…',
]

const SELL_PROGRESS = [
  'Verifying your password…',
  'Placing your sell order…',
  'Almost there…',
]

interface SwapModalProps {
  stock: Stock
  side: 'buy' | 'sell'
  onClose: () => void
}

export default function SwapModal({ stock, side, onClose }: SwapModalProps) {
  const { wallets, walletBackup } = useAuth()
  const { commissionRatePct } = useAppConfig()
  const isSolana = stock.chain === 'solana-mainnet'
  const tradeAddress = isSolana ? getSolanaAddress(wallets) : getEvmAddress(wallets)
  const evmAddress = getEvmAddress(wallets)
  const isEthereumTokenizedStock = isTokenizedStock(stock) && stock.chain === TARGET_TRADE_CHAIN
  const [amount, setAmount] = useState(side === 'buy' ? '10' : '')
  const [maxShares, setMaxShares] = useState<string | null>(null)
  const [multiVenueSell, setMultiVenueSell] = useState(false)
  const [password, setPassword] = useState('')
  const [step, setStep] = useState<'form' | 'done'>('form')
  const [loading, setLoading] = useState(false)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [refreshingQuote, setRefreshingQuote] = useState(false)
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof fetchSwapQuote>> | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [progressIdx, setProgressIdx] = useState(0)
  const quoteGen = useRef(0)

  const quoteMatchesAmount = quote != null && quote.fromAmount === amount
  const progressMessages = side === 'buy'
    ? BUY_PROGRESS
    : multiVenueSell
      ? [
          'Verifying your password…',
          'Selling across both venues…',
          'Second order in progress…',
          'Almost there…',
        ]
      : SELL_PROGRESS
  const purchasing = loading
  const progressMessage = purchasing ? progressMessages[progressIdx] : null
  const canBuy = quoteMatchesAmount && password.length > 0 && !quoteLoading && !purchasing

  function quoteIsReady(q: SwapQuoteResponse | null): boolean {
    if (!q) return false
    if (isSolana) return Boolean(q.solanaTransaction)
    if (q.executionModel === 'pcsx-dutch') return true
    // Multi-venue sells re-quote each leg on the server; the preview tx is illustrative.
    if (q.multiVenue) return true
    if (!q.transactionRequest) return false
    if (q.expiresAt != null && q.expiresAt * 1000 < Date.now() + 10_000) return false
    return true
  }

  function quoteIsFresh(q: SwapQuoteResponse | null): boolean {
    return quoteIsReady(q)
  }

  useEffect(() => {
    if (!walletBackup?.clientId) return
    void warmWalletSession(walletBackup.clientId)
  }, [walletBackup?.clientId])

  useEffect(() => {
    if (!purchasing) {
      setProgressIdx(0)
      return
    }
    const id = setInterval(() => {
      setProgressIdx(i => Math.min(i + 1, progressMessages.length - 1))
    }, 2800)
    return () => clearInterval(id)
  }, [purchasing, progressMessages.length])

  useEffect(() => {
    if (side !== 'sell' || !isTokenizedStock(stock) || !evmAddress) return
    void fetchPortfolio(evmAddress, stock.chain).then(data => {
      const holding = data.portfolio.find(
        p => p.symbol === stock.symbol
          && p.chain === stock.chain
          && p.balanceUnit === 'shares',
      )
      // Use the EXACT balance for Max — never round up. toFixed() rounds half-up, which
      // can produce an amount slightly larger than the true balance (e.g. 0.0033497… →
      // 0.00335), causing the backend to reject the sell as insufficient. Also normalise
      // any scientific-notation string (e.g. 1e-7) to a plain decimal the backend accepts.
      const raw = holding ? String(holding.balance) : '0'
      const exact = /e/i.test(raw)
        ? Number(raw).toFixed(18).replace(/\.?0+$/, '')
        : raw
      const venues = Array.isArray(holding?.venues) ? holding.venues as string[] : []
      setMultiVenueSell(venues.length > 1)
      if (parseFloat(exact) > 0) {
        setMaxShares(exact)
        setAmount(exact)
      }
    }).catch(() => { /* keep empty amount */ })
  }, [side, stock.symbol, stock.chain, stock.sector, evmAddress])

  const loadQuote = useCallback(async (forAmount: string, generation: number) => {
    if (!tradeAddress || !forAmount || parseFloat(forAmount) <= 0) return
    setQuoteLoading(true)
    setError('')
    try {
      const q = await fetchSwapQuote({
        side,
        chain: stock.chain,
        tokenContract: stock.contract,
        amount: forAmount,
        walletAddress: tradeAddress,
      })
      if (generation !== quoteGen.current) return
      if (!quoteIsReady(q)) throw new Error('No market for this amount right now — try a bit more.')
      setQuote(q)
    } catch (err) {
      if (generation !== quoteGen.current) return
      setError(err instanceof Error ? err.message : 'Could not get a price')
      setQuote(null)
    } finally {
      if (generation === quoteGen.current) setQuoteLoading(false)
    }
  }, [tradeAddress, side, stock.chain, stock.contract, isSolana])

  useEffect(() => {
    quoteGen.current += 1
    const generation = quoteGen.current
    setQuote(null)
    setError('')
    const t = setTimeout(() => { void loadQuote(amount, generation) }, 400)
    return () => clearTimeout(t)
  }, [amount, loadQuote])

  async function handleSwap(prefetched?: SwapQuoteResponse | null) {
    if (!tradeAddress || !walletBackup) {
      setError('Account not ready — sign in again')
      return
    }
    if (!password) {
      setError('Enter your password to continue')
      return
    }
    setLoading(true)
    setError('')
    setProgressIdx(0)
    try {
      const enc = isSolana
        ? walletBackup.encryptedShares.ed25519
        : walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Account not set up for trading')

      const [q, share] = await Promise.all([
        prefetched
          ? Promise.resolve(prefetched)
          : quoteMatchesAmount && quoteIsFresh(quote)
            ? Promise.resolve(quote)
            : fetchSwapQuote({
                side,
                chain: stock.chain,
                tokenContract: stock.contract,
                amount,
                walletAddress: tradeAddress,
              }),
        decrypt(enc, password),
      ])
      if (!quoteIsReady(q)) throw new Error('Price moved — tap Try again')
      setQuote(q)

      const result = await executeSwap({
        clientId: walletBackup.clientId,
        share,
        chain: stock.chain,
        transactionRequest: q.transactionRequest,
        solanaTransaction: q.solanaTransaction,
        walletAddress: tradeAddress,
        approvalAddress: q.approvalAddress,
        sellToken: q.sellToken,
        sellAmountRaw: q.sellAmountRaw,
        quoteProvider: q.provider,
        side,
        tokenContract: q.tokenContract ?? stock.contract,
        amount,
        onProgress: () => {
          setProgressIdx(i => Math.min(i + 1, progressMessages.length - 1))
        },
      })
      setTxHash(result.transactionHash)
      setStep('done')
      schedulePortfolioRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order failed')
    } finally {
      setLoading(false)
    }
  }

  async function handleRetry() {
    if (!tradeAddress) return
    setError('')
    setRefreshingQuote(true)
    quoteGen.current += 1
    try {
      const q = await fetchSwapQuote({
        side,
        chain: stock.chain,
        tokenContract: stock.contract,
        amount,
        walletAddress: tradeAddress,
      })
      if (!quoteIsReady(q)) {
        throw new Error('No market for this amount — try a bit more USDC.')
      }
      setQuote(q)
      if (password && walletBackup) {
        await handleSwap(q)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not place order')
    } finally {
      setRefreshingQuote(false)
    }
  }

  const color = tokenColor(stock.symbol)
  const label = getAssetLabel(stock.symbol)
  const actionLabel = side === 'buy' ? `Buy ${label}` : `Sell ${label}`

  const receiveLabel = (() => {
    if (!quote || !quoteMatchesAmount) return null
    const inputUsd = parseFloat(amount)
    const outputUsd = quote.toAmountUsd ? parseFloat(quote.toAmountUsd) : inputUsd
    const usd = formatUsd(outputUsd)
    if (side === 'buy') {
      if (isTokenizedStock(stock)) {
        const shares = quote.toAmountHuman ? formatBalance(quote.toAmountHuman, 6) : null
        return shares
          ? `~${usd} · ${shares} shares of ${stock.symbol}`
          : `~${usd} of ${stock.symbol}`
      }
      const qty = quote.toAmountHuman ? formatBalance(quote.toAmountHuman, 6) : null
      return qty ? `${qty} ${stock.symbol} (~${usd})` : `~${usd} of ${stock.symbol}`
    }
    if (isTokenizedStock(stock)) {
      return `${usd} USDC for ${formatBalance(amount, 6)} shares`
    }
    return `${usd} USDC`
  })()

  const poorRouteWarning = (() => {
    if (!quote || !quoteMatchesAmount || side !== 'buy' || !isTokenizedStock(stock)) return null
    // Compare the route output against the amount actually swapped (net of the inclusive
    // commission) so the fee itself never counts as "poor route" pricing.
    const inputUsd = parseFloat(amount) * (1 - (commissionRatePct || 0) / 100)
    const outputUsd = quote.toAmountUsd ? parseFloat(quote.toAmountUsd) : null
    if (!outputUsd || !inputUsd || outputUsd >= inputUsd * 0.95) return null
    const pct = outputUsd / inputUsd < 0.01
      ? '<1'
      : String(Math.round((outputUsd / inputUsd) * 100))
    return `This route only delivers ~${pct}% of your USDC ($${outputUsd.toFixed(2)} back for $${inputUsd.toFixed(2)}). Consider a larger amount.`
  })()

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[80] p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative bg-surface-card/95 border border-hairline rounded-2xl p-6 w-full max-w-md shadow-card-hover animate-slide-up space-y-5 backdrop-blur-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <AssetIcon symbol={stock.symbol} size={40} fallbackColor={color} variant="transparent" />
          <div className="flex-1 min-w-0">
            <h2 className="text-ink-primary font-semibold font-display">
              {side === 'buy' ? 'Buy' : 'Sell'} {label}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-ink-muted hover:text-ink-primary">✕</button>
        </div>

        {step === 'done' ? (
          <div className="text-center space-y-3 py-4">
            <p className="text-gain text-2xl">✓</p>
            <p className="text-ink-primary font-semibold">
              {side === 'buy' ? `You bought ${label}` : `You sold ${label}`}
            </p>
            {side === 'sell' && (quote?.multiVenue || multiVenueSell) && (
              <p className="text-ink-muted text-xs">
                Sold across both venues — check Activity for each order.
              </p>
            )}
            {txHash && (
              <a
                href={explorerTxUrl(stock.chain, txHash)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary text-xs font-mono hover:underline block truncate"
              >
                {txHash.slice(0, 14)}…{txHash.slice(-8)}
              </a>
            )}
            <button type="button" onClick={onClose} className="btn-primary w-full mt-2">Done</button>
          </div>
        ) : (
          <>
            <div>
              <label className="text-ink-muted text-xs font-medium">
                {side === 'buy'
                  ? 'Pay (USDC)'
                  : isTokenizedStock(stock)
                    ? `Sell (shares of ${label})`
                    : `Sell (${stock.symbol})`}
              </label>
              <div className="flex gap-2 mt-1.5">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                  disabled={purchasing}
                  className="input-elegant w-full text-lg font-mono disabled:opacity-60"
                  placeholder={side === 'sell' && isTokenizedStock(stock) ? '0.000746' : undefined}
                />
                {side === 'sell' && maxShares && isTokenizedStock(stock) && (
                  <button
                    type="button"
                    onClick={() => setAmount(maxShares)}
                    disabled={purchasing}
                    className="btn-ghost border border-hairline text-xs px-3 shrink-0 disabled:opacity-40"
                  >
                    Max
                  </button>
                )}
              </div>
              {side === 'sell' && multiVenueSell && isTokenizedStock(stock) && (
                <p className="text-ink-muted text-[11px] mt-1.5 leading-snug">
                  You hold this stock on two venues. Max sells both in two background orders.
                </p>
              )}
              {side === 'buy' && isEthereumTokenizedStock && (
                <p className="text-ink-muted text-[11px] mt-1.5 leading-snug">
                  $10+ USDC recommended — smaller amounts often fail liquidity checks or get poor pool pricing.
                </p>
              )}
              {side === 'buy' && isEthereumTokenizedStock && (
                <div className="flex gap-2 mt-2">
                  {['5', '10', '25'].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      disabled={purchasing}
                      onClick={() => setAmount(preset)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-colors disabled:opacity-40 ${
                        amount === preset
                          ? 'border-primary bg-primary-muted text-primary'
                          : 'border-hairline text-ink-muted hover:text-ink-primary'
                      }`}
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-surface-raised border border-hairline rounded-xl p-3 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-ink-muted shrink-0">You receive ≈</span>
                <span className="text-ink-primary font-medium text-right">
                  {quoteLoading
                    ? 'Getting price…'
                    : receiveLabel ?? '—'}
                </span>
              </div>
              {side === 'buy' && !isSolana && commissionRatePct > 0 && parseFloat(amount) > 0 && (
                <div className="flex justify-between gap-3 mt-1.5 text-xs">
                  <span className="text-ink-muted shrink-0">Commission ({commissionRatePct}%)</span>
                  <span className="text-ink-secondary text-right">
                    {formatUsd(parseFloat(amount) * commissionRatePct / 100)} · included
                  </span>
                </div>
              )}
              {poorRouteWarning && !quoteLoading && (
                <p className="text-warning text-xs mt-2 leading-snug">{poorRouteWarning}</p>
              )}
              {quote?.tool && quoteMatchesAmount && !quoteLoading && (
                <p className="text-ink-muted text-[11px] mt-2">
                  Best route via {quote.tool}
                  {quote.venue === 'ondo' ? ' · Ondo' : quote.venue === 'xstock' ? ' · xStock' : ''}
                </p>
              )}
            </div>

            <div>
              <label className="text-ink-muted text-xs font-medium">Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && canBuy) void handleSwap()
                }}
                placeholder="Your account password"
                disabled={purchasing}
                className="input-elegant w-full mt-1.5 disabled:opacity-60"
                autoFocus
              />
            </div>

            {progressMessage && (
              <div className="flex items-center gap-3 rounded-xl border border-primary/25 bg-primary-muted px-3 py-2.5">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-primary animate-spin shrink-0">
                  <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3" />
                  <path d="M7 1.5A5.5 5.5 0 0 1 12.5 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <p className="text-primary text-sm font-medium">{progressMessage}</p>
              </div>
            )}

            {error && (
              <div className="space-y-2">
                <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-lg px-3 py-2">{error}</p>
                <button
                  type="button"
                  disabled={refreshingQuote || purchasing}
                  onClick={() => { void handleRetry() }}
                  className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold hover:bg-primary/15 transition-colors disabled:opacity-40"
                >
                  {refreshingQuote ? 'Trying again…' : 'Try again'}
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={!canBuy || refreshingQuote}
              onClick={() => { void handleSwap() }}
              className={`w-full py-3 rounded-xl font-semibold text-sm transition-all disabled:opacity-40 ${
                side === 'buy'
                  ? 'bg-gain text-[#04140C] shadow-glow-gain'
                  : 'bg-loss text-[#1A0608]'
              }`}
            >
              {purchasing
                ? (side === 'buy' ? 'Buying…' : 'Selling…')
                : quoteLoading
                  ? 'Getting price…'
                  : actionLabel}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
