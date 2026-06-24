import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { decrypt } from '../lib/crypto'
import { fetchSwapQuote, executeSwap, formatUsd } from '../lib/api'
import { getEvmAddress } from '../lib/wallets'
import { getAssetLabel } from '../lib/logos'
import AssetIcon from './AssetIcon'
import { tokenColor } from '../lib/assets'
import type { Stock } from '../types'

interface SwapModalProps {
  stock: Stock
  side: 'buy' | 'sell'
  onClose: () => void
}

export default function SwapModal({ stock, side, onClose }: SwapModalProps) {
  const { wallets, walletBackup } = useAuth()
  const evmAddress = getEvmAddress(wallets)
  const [amount, setAmount] = useState(side === 'buy' ? '10' : '1')
  const [password, setPassword] = useState('')
  const [step, setStep] = useState<'quote' | 'confirm' | 'done'>('quote')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof fetchSwapQuote>> | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)

  const loadQuote = useCallback(async () => {
    if (!evmAddress || !amount || parseFloat(amount) <= 0) return
    setLoading(true)
    setError('')
    try {
      const q = await fetchSwapQuote({
        side,
        chain: stock.chain,
        tokenContract: stock.contract,
        amount,
        walletAddress: evmAddress,
      })
      if (!q?.transactionRequest) throw new Error('No swap route found — tried Tatum DeFi and Li.Fi')
      setQuote(q)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed')
      setQuote(null)
    } finally {
      setLoading(false)
    }
  }, [evmAddress, amount, side, stock.chain, stock.contract])

  useEffect(() => {
    const t = setTimeout(() => { void loadQuote() }, 400)
    return () => clearTimeout(t)
  }, [loadQuote])

  async function handleSwap() {
    if (!quote?.transactionRequest || !evmAddress || !walletBackup) {
      setError('Wallet not ready — unlock your wallet first')
      return
    }
    setLoading(true)
    setError('')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available')
      const share = await decrypt(enc, password)

      const result = await executeSwap({
        clientId: walletBackup.clientId,
        share,
        chain: stock.chain,
        transactionRequest: quote.transactionRequest,
        walletAddress: evmAddress,
      })
      setTxHash(result.transactionHash)
      setStep('done')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed')
    } finally {
      setLoading(false)
    }
  }

  const color = tokenColor(stock.symbol)
  const label = getAssetLabel(stock.symbol)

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
          <AssetIcon symbol={stock.symbol} size={40} fallbackColor={color} />
          <div className="flex-1 min-w-0">
            <h2 className="text-ink-primary font-semibold font-display">
              {side === 'buy' ? 'Buy' : 'Sell'} {label}
            </h2>
            <p className="text-ink-muted text-xs">
              Best rate on Base
              {quote?.provider ? ` via ${quote.provider === 'lifi' ? 'Li.Fi' : 'Tatum DeFi'}` : ' · Tatum DeFi + Li.Fi'}
              {' · gas sponsored'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-ink-muted hover:text-ink-primary">✕</button>
        </div>

        {step === 'done' ? (
          <div className="text-center space-y-3 py-4">
            <p className="text-gain text-2xl">✓</p>
            <p className="text-ink-primary font-semibold">Swap submitted</p>
            {txHash && (
              <a
                href={`https://basescan.org/tx/${txHash}`}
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
                {side === 'buy' ? 'Pay (USDC)' : `Sell (${stock.symbol})`}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                className="input-elegant w-full mt-1.5 text-lg font-mono"
              />
            </div>

            {quote && (
              <div className="bg-surface-raised border border-hairline rounded-xl p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-ink-muted">You receive ≈</span>
                  <span className="text-ink-primary font-medium">
                    {side === 'buy' ? stock.symbol : 'USDC'}
                    {quote.toAmountUsd ? ` (${formatUsd(parseFloat(quote.toAmountUsd))})` : ''}
                  </span>
                </div>
                {quote.tool && (
                  <p className="text-ink-muted text-xs">
                    Route: {quote.tool}
                    {quote.provider ? ` (${quote.provider === 'lifi' ? 'Li.Fi' : 'Tatum'})` : ''}
                    {quote.expiresAt && Date.now() / 1000 > quote.expiresAt - 10
                      ? ' · refreshing quote…'
                      : ''}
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
                  disabled={loading || !quote}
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
                    {loading ? 'Signing…' : 'Confirm swap'}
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
