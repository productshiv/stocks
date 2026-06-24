import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { DEPOSIT_ASSETS } from '../lib/logos'

interface DepositModalProps {
  onClose: () => void
  trackingEnabled?: boolean
  onEnableTracking?: () => void
}

export default function DepositModal({ onClose, trackingEnabled, onEnableTracking }: DepositModalProps) {
  const { wallets } = useAuth()
  const [copied, setCopied] = useState(false)

  const address = wallets[0]?.address ?? ''

  useEffect(() => {
    onEnableTracking?.()
  }, [onEnableTracking])

  async function copyAddress() {
    if (!address) return
    await navigator.clipboard.writeText(address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-card/90 border border-white/10 rounded-2xl w-full max-w-md shadow-card-hover animate-slide-up backdrop-blur-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="text-ink-primary font-bold text-lg font-display">Add Money</h2>
            <p className="text-ink-muted text-xs mt-0.5">Send funds to your account</p>
          </div>
          <button
            onClick={onClose}
            className="text-ink-muted hover:text-ink-primary w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            ✕
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Supported assets */}
          <div>
            <p className="text-ink-secondary text-xs font-medium mb-3">You can send any of these</p>
            <div className="grid grid-cols-2 gap-2">
              {DEPOSIT_ASSETS.map(asset => (
                <div
                  key={asset.symbol}
                  className="flex items-center gap-2.5 bg-surface-raised border border-surface-border rounded-xl px-3 py-2.5"
                >
                  <img src={asset.logo} alt={asset.symbol} className="w-7 h-7 rounded-full object-cover" />
                  <div>
                    <p className="text-ink-primary text-sm font-semibold">{asset.symbol}</p>
                    <p className="text-ink-muted text-xs">{asset.name}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Address */}
          <div className="bg-surface-raised border border-surface-border rounded-xl p-4 space-y-3">
            <p className="text-ink-secondary text-xs">Your deposit address</p>
            <div className="bg-surface-muted rounded-lg px-3 py-2.5 border border-surface-border">
              <p className="font-mono text-ink-secondary text-xs break-all leading-relaxed">{address}</p>
            </div>
            <button
              onClick={copyAddress}
              className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                copied
                  ? 'bg-gain-muted text-gain border border-gain/30'
                  : 'bg-primary-muted text-primary border border-primary/30 hover:bg-primary/10'
              }`}
            >
              {copied ? '✓ Copied!' : 'Copy address'}
            </button>
          </div>

          <p className="text-ink-muted text-xs text-center leading-relaxed">
            Funds appear in your portfolio once confirmed. No extra steps needed on your end.
          </p>

          <div className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-caption border ${
            trackingEnabled
              ? 'bg-gain-muted border-gain/25 text-gain'
              : 'bg-primary-muted border-primary/20 text-primary'
          }`}>
            <span>{trackingEnabled ? '✓' : '◌'}</span>
            <span>
              {trackingEnabled
                ? 'Deposit tracking is on — we\'ll notify you when funds arrive'
                : 'Setting up deposit tracking…'}
            </span>
          </div>

          {/* Fiat on-ramps */}
          <div>
            <p className="text-ink-muted text-xs mb-2">Or buy with card</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Coinbase', url: 'https://www.coinbase.com/buy-crypto' },
                { label: 'Transak', url: `https://global.transak.com/?walletAddress=${address}` },
                { label: 'MoonPay', url: 'https://www.moonpay.com/buy' },
              ].map(({ label, url }) => (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-center text-xs font-medium py-2 rounded-lg border border-surface-border text-ink-secondary hover:bg-surface-hover transition-all"
                >
                  {label} ↗
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
