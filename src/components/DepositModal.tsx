import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
  ALL_DEPOSIT_CHAINS,
  EVM_DEPOSIT_CHAINS,
  SOLANA_CHAIN,
  DEPOSIT_ASSETS,
} from '../lib/chains'
import { getEvmAddress, getSolanaAddress } from '../lib/wallets'
import { CHAIN_LOGOS, CRYPTO_LOGOS } from '../lib/logos'

interface DepositModalProps {
  onClose: () => void
  trackingEnabled?: boolean
  onEnableTracking?: () => void
}

export default function DepositModal({ onClose, trackingEnabled, onEnableTracking }: DepositModalProps) {
  const { wallets } = useAuth()
  const [selectedChain, setSelectedChain] = useState(EVM_DEPOSIT_CHAINS[0].id)
  const [copied, setCopied] = useState(false)

  const evmAddress = getEvmAddress(wallets)
  const solanaAddress = getSolanaAddress(wallets)
  const isSolana = selectedChain === SOLANA_CHAIN.id
  const depositAddress = isSolana ? solanaAddress : evmAddress

  useEffect(() => {
    onEnableTracking?.()
  }, [onEnableTracking])

  async function copyAddress() {
    if (!depositAddress) return
    await navigator.clipboard.writeText(depositAddress)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-card/90 border border-hairline rounded-2xl w-full max-w-lg shadow-card-hover animate-slide-up backdrop-blur-2xl max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-hairline sticky top-0 bg-surface-card/95 backdrop-blur-xl z-10">
          <div>
            <h2 className="text-ink-primary font-bold text-lg font-display">Add Money</h2>
            <p className="text-ink-muted text-xs mt-0.5">Deposit on any supported chain</p>
          </div>
          <button
            onClick={onClose}
            className="text-ink-muted hover:text-ink-primary w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            ✕
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Chain picker */}
          <div>
            <p className="text-ink-secondary text-xs font-medium mb-2">Supported networks</p>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DEPOSIT_CHAINS.map(chain => (
                <button
                  key={chain.id}
                  type="button"
                  onClick={() => setSelectedChain(chain.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium border transition-all ${
                    selectedChain === chain.id
                      ? 'bg-primary-muted border-primary/40 text-primary'
                      : 'border-hairline text-ink-muted hover:border-hairline-strong hover:text-ink-secondary'
                  }`}
                >
                  {CHAIN_LOGOS[chain.id] && (
                    <img src={CHAIN_LOGOS[chain.id]} alt="" className="w-4 h-4 rounded-full" />
                  )}
                  {chain.shortLabel}
                </button>
              ))}
            </div>
            {!isSolana && (
              <p className="text-ink-muted text-[11px] mt-2 leading-relaxed">
                Same address on all EVM chains. After a deposit confirms, we prompt you to bridge to BNB Chain (one password tap).
              </p>
            )}
            {isSolana && !solanaAddress && (
              <p className="text-amber-500/90 text-[11px] mt-2">
                Solana address not available yet — recreate your wallet or sign in again to provision Solana.
              </p>
            )}
          </div>

          {/* Supported assets */}
          <div>
            <p className="text-ink-secondary text-xs font-medium mb-3">Accepted assets</p>
            <div className="grid grid-cols-2 gap-2">
              {DEPOSIT_ASSETS.filter(a => isSolana ? a.symbol === 'USDC' || a.symbol === 'SOL' : a.symbol !== 'SOL').map(asset => (
                <div
                  key={asset.symbol}
                  className="flex items-center gap-2.5 bg-surface-raised border border-surface-border rounded-xl px-3 py-2.5"
                >
                  <img
                    src={asset.symbol === 'SOL' ? CHAIN_LOGOS['solana-mainnet'] : (CRYPTO_LOGOS[asset.symbol] ?? '')}
                    alt={asset.symbol}
                    className="w-7 h-7 rounded-full object-cover"
                  />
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
            <p className="text-ink-secondary text-xs">
              Your {ALL_DEPOSIT_CHAINS.find(c => c.id === selectedChain)?.label} deposit address
            </p>
            <div className="bg-surface-muted rounded-lg px-3 py-2.5 border border-surface-border min-h-[3rem] flex items-center">
              {depositAddress ? (
                <p className="font-mono text-ink-secondary text-xs break-all leading-relaxed">{depositAddress}</p>
              ) : (
                <p className="text-ink-muted text-xs">No address available</p>
              )}
            </div>
            <button
              onClick={copyAddress}
              disabled={!depositAddress}
              className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-40 ${
                copied
                  ? 'bg-gain-muted text-gain border border-gain/30'
                  : 'bg-primary-muted text-primary border border-primary/30 hover:bg-primary/10'
              }`}
            >
              {copied ? '✓ Copied!' : 'Copy address'}
            </button>
          </div>

          <p className="text-ink-muted text-xs text-center leading-relaxed">
            Funds appear once confirmed on-chain. Cross-chain deposits open an in-app bridge — your wallet password is required to sign.
          </p>

          <div className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-caption border ${
            trackingEnabled
              ? 'bg-gain-muted border-gain/25 text-gain'
              : 'bg-primary-muted border-primary/20 text-primary'
          }`}>
            <span>{trackingEnabled ? '✓' : '◌'}</span>
            <span>
              {trackingEnabled
                ? 'Deposit tracking on all networks — we\'ll notify you when funds arrive'
                : 'Setting up multi-chain deposit tracking…'}
            </span>
          </div>

          {/* Fiat on-ramps */}
          <div>
            <p className="text-ink-muted text-xs mb-2">Or buy with card</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Coinbase', url: 'https://www.coinbase.com/buy-crypto' },
                { label: 'Transak', url: `https://global.transak.com/?walletAddress=${evmAddress}` },
                { label: 'MoonPay', url: `https://www.moonpay.com/buy?walletAddress=${evmAddress}` },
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
