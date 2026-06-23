import { useState } from 'react'
import { useAuth, type ProvisionedWallet } from '../contexts/AuthContext'

interface DepositModalProps {
  onClose: () => void
}

const CHAIN_ICONS: Record<string, string> = {
  'ethereum-mainnet': '⟠',
  'base-mainnet': '🔵',
  'polygon-mainnet': '⬡',
  'arb-one-mainnet': '🔷',
}

export default function DepositModal({ onClose }: DepositModalProps) {
  const { wallets } = useAuth()
  const [activeChain, setActiveChain] = useState(wallets[0]?.chain ?? 'ethereum-mainnet')
  const [copied, setCopied] = useState(false)

  const wallet = wallets.find(w => w.chain === activeChain) ?? wallets[0]

  async function copyAddress() {
    if (!wallet) return
    await navigator.clipboard.writeText(wallet.address)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-card border border-surface-border rounded-2xl w-full max-w-md shadow-2xl animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-surface-border">
          <div>
            <h2 className="text-ink-primary font-bold text-lg">Deposit Crypto</h2>
            <p className="text-ink-muted text-xs mt-0.5">Send assets to your provisioned wallet</p>
          </div>
          <button
            onClick={onClose}
            className="text-ink-muted hover:text-ink-primary transition-colors w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Chain selector */}
          <div>
            <p className="text-ink-secondary text-xs font-medium uppercase tracking-wider mb-2">Network</p>
            <div className="grid grid-cols-4 gap-2">
              {wallets.map(w => (
                <button
                  key={w.chain}
                  onClick={() => setActiveChain(w.chain)}
                  className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border text-center transition-all ${
                    activeChain === w.chain
                      ? 'border-accent bg-accent/10 text-accent'
                      : 'border-surface-border text-ink-secondary hover:border-surface-hover hover:bg-surface-raised'
                  }`}
                >
                  <span className="text-lg leading-none">{CHAIN_ICONS[w.chain] ?? '◎'}</span>
                  <span className="text-xs font-medium leading-none">{w.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Wallet card */}
          {wallet && <WalletCard wallet={wallet} copied={copied} onCopy={copyAddress} />}

          {/* Warning */}
          <div className="flex gap-2.5 bg-amber-500/5 border border-amber-500/20 rounded-xl px-4 py-3">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="flex-shrink-0 mt-0.5 text-amber-400">
              <path d="M7 1L13 12H1L7 1z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/>
              <path d="M7 5v3M7 9.5v.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
            </svg>
            <p className="text-amber-400/80 text-xs leading-relaxed">
              Only send <strong className="text-amber-400">{wallet?.symbol}</strong> and ERC-20 tokens on the <strong className="text-amber-400">{wallet?.label}</strong> network to this address. Sending the wrong asset will result in permanent loss.
            </p>
          </div>

          {/* On-ramp links */}
          <div>
            <p className="text-ink-secondary text-xs font-medium uppercase tracking-wider mb-2">Buy with fiat</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Coinbase', url: 'https://www.coinbase.com/buy-crypto', color: 'text-blue-400 border-blue-500/20 hover:bg-blue-500/5' },
                { label: 'Transak', url: `https://global.transak.com/?walletAddress=${wallet?.address}`, color: 'text-purple-400 border-purple-500/20 hover:bg-purple-500/5' },
                { label: 'MoonPay', url: 'https://www.moonpay.com/buy', color: 'text-indigo-400 border-indigo-500/20 hover:bg-indigo-500/5' },
              ].map(({ label, url, color }) => (
                <a
                  key={label}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`text-center text-xs font-medium py-2 rounded-lg border transition-all ${color}`}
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

function WalletCard({ wallet, copied, onCopy }: {
  wallet: ProvisionedWallet
  copied: boolean
  onCopy: () => void
}) {
  return (
    <div className="bg-surface-raised border border-surface-border rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center">
            <span className="text-accent text-xs font-bold">{wallet.symbol[0]}</span>
          </div>
          <div>
            <p className="text-ink-primary text-xs font-semibold">{wallet.label}</p>
            <p className="text-ink-muted text-xs">{wallet.symbol} address</p>
          </div>
        </div>
        <span className="text-xs text-gain bg-gain/10 border border-gain/20 px-2 py-0.5 rounded-full">Active</span>
      </div>

      {/* Address display */}
      <div className="bg-bg rounded-lg px-3 py-2.5 border border-surface-border">
        <p className="font-mono text-ink-secondary text-xs break-all leading-relaxed">
          {wallet.address}
        </p>
      </div>

      {/* Copy button */}
      <button
        onClick={onCopy}
        className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-all ${
          copied
            ? 'bg-gain/20 text-gain border border-gain/30'
            : 'bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25'
        }`}
      >
        {copied ? (
          <>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 7l3.5 3.5L12 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Copied!
          </>
        ) : (
          <>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="4" y="4" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.2"/>
              <path d="M10 4V2.5A1.5 1.5 0 0 0 8.5 1H2.5A1.5 1.5 0 0 0 1 2.5V8.5A1.5 1.5 0 0 0 2.5 10H4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
            </svg>
            Copy Address
          </>
        )}
      </button>
    </div>
  )
}
