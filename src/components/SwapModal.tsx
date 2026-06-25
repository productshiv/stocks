import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { decrypt } from '../lib/crypto'
import { fetchSwapQuote, executeSwap, formatUsd, formatBalance, warmWalletSession, fetchPortfolioAllChains } from '../lib/api'
import type { SwapQuoteResponse } from '../types'
import { getEvmAddress } from '../lib/wallets'
import { getAssetLabel } from '../lib/logos'
import AssetIcon from './AssetIcon'
import { tokenColor } from '../lib/assets'
import { explorerTxUrl } from '../lib/chains'
import type { Stock } from '../types'

interface SwapModalProps {
  stock: Stock
  side: 'buy' | 'sell'
  onClose: () => void
}

export default function SwapModal({ stock, side, onClose }: SwapModalProps) {
  const { wallets, walletBackup } = useAuth()
  const evmAddress = getEvmAddress(wallets)
  const [amount, setAmount] = useState(side === 'buy' ? '10' : '')
  const [maxShares, setMaxShares] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [step, setStep] = useState<'quote' | 'confirm' | 'done'>('quote')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof fetchSwapQuote>> | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [signingStatus, setSigningStatus] = useState<'idle' | 'pending' | 'done'>('idle')
  const quoteGen = useRef(0)

  const quoteMatchesAmount = quote != null && quote.fromAmount === amount

  function quoteIsFresh(q: SwapQuoteResponse | null): boolean {
    if (!q?.transactionRequest) return false
    if (q.expiresAt != null && q.expiresAt * 1000 < Date.now() + 10_000) return false
    return true
  }

  useEffect(() => {
    if (step !== 'confirm' || !walletBackup?.clientId) return
    void warmWalletSession(walletBackup.clientId)
  }, [step, walletBackup?.clientId])

  useEffect(() => {
    if (side !== 'sell' || stock.sector !== 'xStocks' || !evmAddress) return
    void fetchPortfolioAllChains(evmAddress).then(data => {
      const holding = data.portfolio.find(
        p => p.symbol === stock.symbol
          && p.chain === stock.chain
          && p.balanceUnit === 'shares',
      )
      const shares = holding ? parseFloat(String(holding.balance)) : 0
      if (shares > 0) {
        const formatted = shares.toFixed(6).replace(/\.?0+$/, '')
        setMaxShares(formatted)
        setAmount(formatted)
      }
    }).catch(() => { /* keep empty amount */ })
  }, [side, stock.symbol, stock.chain, stock.sector, evmAddress])

  const loadQuote = useCallback(async (forAmount: string, generation: number) => {
    if (!evmAddress || !forAmount || parseFloat(forAmount) <= 0) return
    setLoading(true)
    setError('')
    try {
      const q = await fetchSwapQuote({
        side,
        chain: stock.chain,
        tokenContract: stock.contract,
        amount: forAmount,
        walletAddress: evmAddress,
      })
      if (generation !== quoteGen.current) return
      if (!q?.transactionRequest) throw new Error('No swap route found — tried Tatum DeFi and Li.Fi')
      setQuote(q)
    } catch (err) {
      if (generation !== quoteGen.current) return
      setError(err instanceof Error ? err.message : 'Quote failed')
      setQuote(null)
    } finally {
      if (generation === quoteGen.current) setLoading(false)
    }
  }, [evmAddress, side, stock.chain, stock.contract])

  useEffect(() => {
    quoteGen.current += 1
    const generation = quoteGen.current
    setQuote(null)
    setError('')
    setStep('quote')
    const t = setTimeout(() => { void loadQuote(amount, generation) }, 400)
    return () => clearTimeout(t)
  }, [amount, loadQuote])

  async function handleSwap() {
    if (!evmAddress || !walletBackup) {
      setError('Wallet not ready — unlock your wallet first')
      return
    }
    setLoading(true)
    setError('')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available')

      const [q, share] = await Promise.all([
        quoteMatchesAmount && quoteIsFresh(quote)
          ? Promise.resolve(quote)
          : fetchSwapQuote({
              side,
              chain: stock.chain,
              tokenContract: stock.contract,
              amount,
              walletAddress: evmAddress,
            }),
        decrypt(enc, password),
      ])
      if (!q?.transactionRequest) throw new Error('Quote expired — try again')
      setQuote(q)

      const result = await executeSwap({
        clientId: walletBackup.clientId,
        share,
        chain: stock.chain,
        transactionRequest: q.transactionRequest,
        walletAddress: evmAddress,
        approvalAddress: q.approvalAddress,
        sellToken: q.sellToken,
        sellAmountRaw: q.sellAmountRaw,
        side,
        tokenContract: stock.contract,
        amount,
        onProgress: status => {
          if (status === 'pending') setSigningStatus('pending')
        },
      })
      setSigningStatus('done')
      setTxHash(result.transactionHash)
      setStep('done')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed')
      setSigningStatus('idle')
    } finally {
      setLoading(false)
    }
  }

  const color = tokenColor(stock.symbol)
  const label = getAssetLabel(stock.symbol)

  const receiveLabel = (() => {
    if (!quote || !quoteMatchesAmount) return null
    const usd = quote.toAmountUsd
      ? formatUsd(parseFloat(quote.toAmountUsd))
      : formatUsd(parseFloat(amount))
    if (side === 'buy') {
      if (stock.sector === 'xStocks') {
        return `~${usd} of ${stock.symbol}`
      }
      const qty = quote.toAmountHuman ? formatBalance(quote.toAmountHuman, 6) : null
      return qty ? `${qty} ${stock.symbol} (~${usd})` : `~${usd} of ${stock.symbol}`
    }
    if (stock.sector === 'xStocks') {
      return `${usd} USDC for ${formatBalance(amount, 6)} shares`
    }
    return `${usd} USDC`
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
            <p className="text-ink-primary font-semibold">Swap submitted</p>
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
                  : stock.sector === 'xStocks'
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
                  className="input-elegant w-full text-lg font-mono"
                  placeholder={side === 'sell' && stock.sector === 'xStocks' ? '0.000746' : undefined}
                />
                {side === 'sell' && maxShares && stock.sector === 'xStocks' && (
                  <button
                    type="button"
                    onClick={() => setAmount(maxShares)}
                    className="btn-ghost border border-hairline text-xs px-3 shrink-0"
                  >
                    Max
                  </button>
                )}
              </div>
            </div>

            {(loading || receiveLabel) && (
              <div className="bg-surface-raised border border-hairline rounded-xl p-3 text-sm space-y-1">
                <div className="flex justify-between gap-3">
                  <span className="text-ink-muted shrink-0">You receive ≈</span>
                  <span className="text-ink-primary font-medium text-right">
                    {loading && !quoteMatchesAmount
                      ? 'Fetching quote…'
                      : receiveLabel ?? '—'}
                  </span>
                </div>
                {quote?.tool && quoteMatchesAmount && (
                  <p className="text-ink-muted text-xs">
                    Route: {quote.tool}
                    {quote.provider ? ` (${quote.provider === 'lifi' ? 'Li.Fi' : 'Tatum'})` : ''}
                  </p>
                )}
              </div>
            )}

            {step === 'confirm' && (
              <div>
                <label className="text-ink-muted text-xs font-medium">Wallet password</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Unlock to sign"
                  className="input-elegant w-full mt-1.5"
                  autoFocus
                />
              </div>
            )}

            {error && (
              <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-lg px-3 py-2">{error}</p>
            )}

            <div className="grid grid-cols-2 gap-3">
              {step === 'quote' ? (
                <button
                  type="button"
                  disabled={loading || !quoteMatchesAmount}
                  onClick={() => setStep('confirm')}
                  className={`col-span-2 py-3 rounded-xl font-semibold text-sm transition-all disabled:opacity-40 ${
                    side === 'buy'
                      ? 'bg-gain text-[#04140C] shadow-glow-gain'
                      : 'bg-loss text-[#1A0608]'
                  }`}
                >
                  {loading ? 'Fetching quote…' : `Review ${side}`}
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => setStep('quote')} className="btn-ghost border border-hairline">
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={loading || !password}
                    onClick={() => { void handleSwap() }}
                    className="bg-neon-cyan text-[#04121A] font-semibold rounded-xl disabled:opacity-40"
                  >
                    {loading ? (signingStatus === 'pending' ? 'Signing on chain…' : 'Signing…') : 'Confirm swap'}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
