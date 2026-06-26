import { useState, useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../contexts/AuthContext'
import { decrypt } from '../lib/crypto'
import { executeWithdraw, warmWalletSession, formatBalance, fetchPortfolioAllChains } from '../lib/api'
import { getEvmAddress } from '../lib/wallets'
import { chainLabel, explorerTxUrl } from '../lib/chains'
import { CHAIN_LOGOS, getAssetLabel } from '../lib/logos'
import AssetIcon from './AssetIcon'
import type { PortfolioItem, DepositAction } from '../types'

interface WithdrawModalProps {
  evmAddress: string
  onClose: () => void
  onSuccess?: () => void
  onBridge?: (action: DepositAction) => void
  onExport?: () => void
}

const WITHDRAW_CHAINS = new Set([
  'bsc-mainnet',
  'base-mainnet',
  'ethereum-mainnet',
  'arb-one-mainnet',
  'polygon-mainnet',
  'monad-mainnet',
])

function hasWithdrawableBalance(item: PortfolioItem): boolean {
  return parseFloat(String(item.balance ?? 0)) > 0
}

function bnbBalanceOnChain(holdings: PortfolioItem[], chain: string): number {
  const row = holdings.find(h =>
    String(h.chain) === chain && String(h.symbol ?? '').toUpperCase() === 'BNB',
  )
  return parseFloat(String(row?.balance ?? 0))
}

const MIN_BNB_FOR_GAS = 0.00001

export default function WithdrawModal({ evmAddress, onClose, onSuccess, onBridge, onExport }: WithdrawModalProps) {
  const { wallets, walletBackup } = useAuth()
  const walletAddress = getEvmAddress(wallets) ?? evmAddress

  const [holdings, setHoldings] = useState<PortfolioItem[]>([])
  const [holdingsLoading, setHoldingsLoading] = useState(true)
  const [holdingsError, setHoldingsError] = useState('')

  const [selectedIdx, setSelectedIdx] = useState(0)
  const [amount, setAmount] = useState('')
  const [toAddress, setToAddress] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [txHash, setTxHash] = useState<string | null>(null)

  const holding = holdings[selectedIdx]
  const chain = String(holding?.chain ?? 'bsc-mainnet')
  const symbol = String(holding?.symbol ?? '')
  const maxBalance = holding ? parseFloat(String(holding.balance ?? 0)) : 0
  const isShares = holding?.balanceUnit === 'shares'
  const isBscStable = chain === 'bsc-mainnet' && ['USDC', 'USDT'].includes(symbol.toUpperCase())

  function openBridgeToBase() {
    if (!onBridge || !holding) return
    onBridge({
      id: 0,
      evmAddress: '',
      sourceChain: 'bsc-mainnet',
      destChain: 'base-mainnet',
      symbol: symbol.toUpperCase(),
      amount: amount || String(maxBalance),
      amountRaw: null,
      txId: null,
      actionType: 'bridge',
      status: 'ready',
      bridgeUrl: null,
      message: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    onClose()
  }

  useEffect(() => {
    if (!walletBackup?.clientId) return
    void warmWalletSession(walletBackup.clientId)
  }, [walletBackup?.clientId])

  useEffect(() => {
    let cancelled = false
    setHoldingsLoading(true)
    setHoldingsError('')
    void fetchPortfolioAllChains(evmAddress)
      .then(data => {
        if (cancelled) return
        const items = data.portfolio
          .filter(item => WITHDRAW_CHAINS.has(String(item.chain ?? '')))
          .filter(hasWithdrawableBalance)
          .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
        setHoldings(items)
      })
      .catch(err => {
        if (cancelled) return
        setHoldingsError(err instanceof Error ? err.message : 'Could not load wallet balances')
        setHoldings([])
      })
      .finally(() => {
        if (!cancelled) setHoldingsLoading(false)
      })
    return () => { cancelled = true }
  }, [evmAddress])

  useEffect(() => {
    if (!holding || maxBalance <= 0) {
      setAmount('')
      return
    }
    const formatted = maxBalance.toFixed(isShares ? 6 : 4).replace(/\.?0+$/, '')
    setAmount(formatted)
  }, [selectedIdx, holding, maxBalance, isShares])

  async function handleWithdraw() {
    if (!walletAddress || !walletBackup) {
      setError('Wallet not ready — unlock your wallet first')
      return
    }
    if (!toAddress || !/^0x[a-fA-F0-9]{40}$/.test(toAddress)) {
      setError('Enter a valid destination address (0x…)')
      return
    }
    const amt = parseFloat(amount)
    if (!amount || isNaN(amt) || amt <= 0) {
      setError('Enter a valid amount')
      return
    }
    if (amt > maxBalance) {
      setError('Amount exceeds your balance')
      return
    }
    if (chain === 'bsc-mainnet' && symbol.toUpperCase() !== 'BNB') {
      const bnb = bnbBalanceOnChain(holdings, chain)
      if (bnb < MIN_BNB_FOR_GAS) {
        setError(
          `Not enough BNB for gas — you have ${formatBalance(bnb, 6)} BNB but need about 0.00001 BNB on BNB Chain.`,
        )
        return
      }
    }

    setLoading(true)
    setError('')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available')
      const share = await decrypt(enc, password)
      const result = await executeWithdraw({
        clientId: walletBackup.clientId,
        share,
        chain,
        token: holding?.tokenAddress ? String(holding.tokenAddress) : symbol,
        amount,
        toAddress,
        walletAddress,
      })
      setTxHash(result.transactionHash)
      onSuccess?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Withdraw failed')
    } finally {
      setLoading(false)
    }
  }

  if (holdingsLoading) {
    return (
      <ModalShell onClose={onClose} title="Withdraw" subtitle="Send to any external wallet">
        <p className="text-ink-muted text-sm text-center py-8">Loading wallet balances…</p>
      </ModalShell>
    )
  }

  if (holdingsError) {
    return (
      <ModalShell onClose={onClose} title="Withdraw" subtitle="Send to any external wallet">
        <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{holdingsError}</p>
      </ModalShell>
    )
  }

  if (holdings.length === 0) {
    return (
      <ModalShell onClose={onClose} title="Withdraw">
        <p className="text-ink-muted text-sm text-center py-6">
          No withdrawable balances yet. If you just deposited, wait for on-chain confirmation and try again.
        </p>
      </ModalShell>
    )
  }

  return (
    <ModalShell onClose={onClose} title="Withdraw" subtitle="Send to any external wallet">
      {txHash ? (
        <div className="space-y-4 text-center py-2">
          <div className="text-4xl">✓</div>
          <p className="text-ink-primary font-semibold">Withdrawal submitted</p>
          <a
            href={explorerTxUrl(chain, txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent text-sm hover:underline break-all"
          >
            View on {chainLabel(chain)} ↗
          </a>
          <button onClick={onClose} className="btn-ghost border border-hairline w-full mt-2">
            Done
          </button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault()
            if (!loading && password) void handleWithdraw()
          }}
        >
          <div>
            <p className="text-ink-secondary text-xs font-medium mb-2">Asset</p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {holdings.map((h, i) => {
                const sym = String(h.symbol ?? '???')
                const ch = String(h.chain ?? 'bsc-mainnet')
                const bal = parseFloat(String(h.balance ?? 0))
                const isNative = sym.toUpperCase() === 'BNB' || sym.toUpperCase() === 'ETH'
                const balDecimals = h.balanceUnit === 'shares' ? 6 : isNative ? 6 : 4
                return (
                  <button
                    key={`${ch}-${h.tokenAddress ?? sym}-${i}`}
                    type="button"
                    onClick={() => setSelectedIdx(i)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
                      selectedIdx === i
                        ? 'border-primary/40 bg-primary-muted'
                        : 'border-hairline hover:border-hairline-strong'
                    }`}
                  >
                    <AssetIcon symbol={sym} size={32} />
                    <div className="flex-1 min-w-0">
                      <p className="text-ink-primary text-sm font-medium truncate">
                        {getAssetLabel(sym) || sym}
                      </p>
                      <p className="text-ink-muted text-xs flex items-center gap-1">
                        {CHAIN_LOGOS[ch] && <img src={CHAIN_LOGOS[ch]} alt="" className="w-3 h-3 rounded-full" />}
                        {chainLabel(ch)} · {formatBalance(bal, balDecimals)}
                        {h.balanceUnit === 'shares' ? ' shares' : ` ${sym}`}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-ink-secondary text-xs font-medium">Amount</label>
              <button
                type="button"
                onClick={() => {
                  const formatted = maxBalance.toFixed(isShares ? 6 : 4).replace(/\.?0+$/, '')
                  setAmount(formatted)
                }}
                className="text-xs text-accent hover:text-accent-hover"
              >
                Max
              </button>
            </div>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="w-full bg-surface-raised border border-hairline rounded-xl px-4 py-2.5 text-ink-primary font-mono text-sm focus:outline-none focus:border-primary/50"
            />
          </div>

          <div>
            <label className="text-ink-secondary text-xs font-medium mb-1.5 block">Destination address</label>
            <input
              type="text"
              placeholder="0x…"
              value={toAddress}
              onChange={e => setToAddress(e.target.value.trim())}
              className="w-full bg-surface-raised border border-hairline rounded-xl px-4 py-2.5 text-ink-primary font-mono text-sm focus:outline-none focus:border-primary/50"
            />
          </div>

          <div>
            <label className="text-ink-secondary text-xs font-medium mb-1.5 block">Wallet password</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full bg-surface-raised border border-hairline rounded-xl px-4 py-2.5 text-ink-primary text-sm focus:outline-none focus:border-primary/50"
            />
          </div>

          {error && (
            <div className="space-y-2">
              <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{error}</p>
              {(error.includes('Bridge to Base') || error.includes('signing relay') || error.includes('backup share')) && (
                <div className="flex flex-col gap-2">
                  {onBridge && isBscStable && (
                    <button
                      type="button"
                      onClick={openBridgeToBase}
                      className="w-full text-center text-xs font-semibold px-4 py-2.5 rounded-xl bg-neon-cyan text-[#04121A] shadow-glow hover:brightness-110 transition-all"
                    >
                      Bridge to Base
                    </button>
                  )}
                  {onExport && (
                    <button
                      type="button"
                      onClick={onExport}
                      className="w-full text-center text-xs font-semibold px-4 py-2.5 rounded-xl border border-amber-500/30 text-amber-200/90 hover:bg-amber-500/10 transition-all"
                    >
                      Export private key
                    </button>
                  )}
                </div>
              )}
              {error.includes('Rescue USDC') && (
                <p className="text-ink-muted text-xs leading-relaxed px-1">
                  Export your key, then use Rescue USDC to MetaMask on the export screen — it bypasses Tatum&apos;s broken BSC relay.
                </p>
              )}
              {error.includes('Base') && !error.includes('Bridge to Base') && !error.includes('Rescue USDC') && (
                <p className="text-ink-muted text-xs leading-relaxed px-1">
                  Tip: open Portfolio → use Bridge to Base on your BNB Chain balance, then withdraw from Base.
                </p>
              )}
            </div>
          )}

          {(isBscStable || chain === 'bsc-mainnet') && (onBridge || onExport) && !error && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2.5 space-y-2">
              <p className="text-ink-muted text-[11px] leading-relaxed">
                BNB Chain in-app signing may fail. Export your key, then use Rescue USDC to MetaMask — or try Bridge to Base.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                {onBridge && isBscStable && (
                  <button
                    type="button"
                    onClick={openBridgeToBase}
                    className="flex-1 text-center text-xs font-semibold px-4 py-2 rounded-xl border border-primary/30 text-accent hover:bg-primary-muted transition-all"
                  >
                    Bridge to Base
                  </button>
                )}
                {onExport && (
                  <button
                    type="button"
                    onClick={onExport}
                    className="flex-1 text-center text-xs font-semibold px-4 py-2 rounded-xl border border-amber-500/30 text-amber-200/90 hover:bg-amber-500/10 transition-all"
                  >
                    Export key
                  </button>
                )}
              </div>
            </div>
          )}

          <p className="text-ink-muted text-[11px] leading-relaxed">
            {chain === 'bsc-mainnet'
              ? `BNB Chain withdrawals need a tiny amount of BNB for gas (you have ${formatBalance(bnbBalanceOnChain(holdings, chain), 6)} BNB). Double-check the destination — withdrawals cannot be reversed.`
              : `Gas is sponsored on ${chainLabel(chain)}. Double-check the destination — withdrawals cannot be reversed.`}
          </p>

          <button
            type="submit"
            disabled={loading || !password}
            className="w-full bg-gain hover:bg-gain/90 disabled:opacity-40 text-[#04140C] font-semibold py-3 rounded-xl transition-all"
          >
            {loading ? 'Sending…' : 'Withdraw'}
          </button>
        </form>
      )}
    </ModalShell>
  )
}

function ModalShell({
  onClose, title, subtitle, children,
}: {
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return createPortal(
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[70] p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-card border border-hairline rounded-2xl w-full max-w-md shadow-card-hover max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-hairline flex-shrink-0">
          <div>
            <h2 className="text-ink-primary font-bold text-lg font-display">{title}</h2>
            {subtitle && <p className="text-ink-muted text-xs mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-ink-muted hover:text-ink-primary w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            ✕
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
