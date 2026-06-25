import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../contexts/AuthContext'
import { decrypt } from '../lib/crypto'
import {
  fetchBridgeQuote,
  executeBridge,
  warmWalletSession,
  formatUsd,
} from '../lib/api'
import { getEvmAddress } from '../lib/wallets'
import { chainLabel, explorerTxUrl } from '../lib/chains'
import { CHAIN_LOGOS } from '../lib/logos'
import type { DepositAction, BridgeQuoteResponse } from '../types'
import { DEPOSIT_REFRESH_EVENT } from '../lib/depositEvents'

interface BridgeModalProps {
  action: DepositAction
  onClose: () => void
  onSuccess?: () => void
}

export default function BridgeModal({ action, onClose, onSuccess }: BridgeModalProps) {
  const { wallets, walletBackup } = useAuth()
  const evmAddress = getEvmAddress(wallets)

  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(true)
  const [executing, setExecuting] = useState(false)
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<BridgeQuoteResponse | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  const isSolana = action.sourceChain === 'solana-mainnet'

  useEffect(() => {
    if (!walletBackup?.clientId) return
    void warmWalletSession(walletBackup.clientId)
  }, [walletBackup?.clientId])

  useEffect(() => {
    if (isSolana || !evmAddress) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    void fetchBridgeQuote({
      sourceChain: action.sourceChain,
      symbol: action.symbol,
      amount: action.amount,
      amountRaw: action.amountRaw,
      walletAddress: evmAddress,
      actionId: action.id,
    })
      .then(q => setQuote(q))
      .catch(err => setError(err instanceof Error ? err.message : 'Could not load bridge quote'))
      .finally(() => setLoading(false))
  }, [action, evmAddress, isSolana])

  async function handleBridge() {
    if (!evmAddress || !walletBackup || !quote?.transactionRequest) {
      setError('Bridge not ready')
      return
    }
    setExecuting(true)
    setError('')
    setStatus('Preparing…')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available')
      const share = await decrypt(enc, password)
      const result = await executeBridge({
        clientId: walletBackup.clientId,
        share,
        sourceChain: action.sourceChain,
        walletAddress: evmAddress,
        transactionRequest: quote.transactionRequest,
        approvalAddress: quote.approvalAddress,
        sellToken: quote.sellToken,
        sellAmountRaw: quote.sellAmountRaw,
        actionId: action.id,
        onProgress: s => {
          if (s === 'pending') setStatus('Bridging…')
        },
      })
      setTxHash(result.transactionHash)
      window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
      onSuccess?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bridge failed')
    } finally {
      setExecuting(false)
      setStatus('')
    }
  }

  const receiveLabel = quote?.toAmountHuman
    ? `${quote.toAmountHuman} USDC on BNB Chain`
  : quote?.toAmountUsd
    ? `~${formatUsd(parseFloat(quote.toAmountUsd))} USDC on BNB Chain`
    : 'USDC on BNB Chain'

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
            <h2 className="text-ink-primary font-bold text-lg font-display">Bridge to BNB Chain</h2>
            <p className="text-ink-muted text-xs mt-0.5">Move funds for trading — signed in-app</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-ink-muted hover:text-ink-primary w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            ✕
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {txHash ? (
            <SuccessView
              chain={action.sourceChain}
              txHash={txHash}
              receiveLabel={receiveLabel}
              onClose={onClose}
            />
          ) : isSolana ? (
            <SolanaFallback action={action} onClose={onClose} />
          ) : loading ? (
            <p className="text-ink-muted text-sm text-center py-8">Finding best bridge route…</p>
          ) : (
            <>
              <div className="bg-surface-raised border border-hairline rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink-muted">From</span>
                  <span className="text-ink-primary font-medium flex items-center gap-1.5">
                    {CHAIN_LOGOS[action.sourceChain] && (
                      <img src={CHAIN_LOGOS[action.sourceChain]} alt="" className="w-4 h-4 rounded-full" />
                    )}
                    {action.amount} {action.symbol} · {chainLabel(action.sourceChain)}
                  </span>
                </div>
                <div className="text-center text-ink-muted text-xs">↓</div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink-muted">To</span>
                  <span className="text-ink-primary font-medium flex items-center gap-1.5">
                    {CHAIN_LOGOS['bsc-mainnet'] && (
                      <img src={CHAIN_LOGOS['bsc-mainnet']} alt="" className="w-4 h-4 rounded-full" />
                    )}
                    {receiveLabel}
                  </span>
                </div>
                {quote?.tool && (
                  <p className="text-ink-muted text-[11px]">Route via {quote.tool}</p>
                )}
              </div>

              <p className="text-ink-muted text-xs leading-relaxed">
                ETH and other native deposits bridge to <strong className="text-ink-secondary">USDC on BNB Chain</strong> so you can trade without holding BNB. Gas on {chainLabel(action.sourceChain)} is sponsored.
              </p>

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
                <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{error}</p>
              )}

              {status && (
                <p className="text-primary text-sm text-center">{status}</p>
              )}

              <button
                type="button"
                onClick={() => { void handleBridge() }}
                disabled={executing || !password || !quote?.transactionRequest}
                className="w-full bg-gain hover:bg-gain/90 disabled:opacity-40 text-[#04140C] font-semibold py-3 rounded-xl transition-all"
              >
                {executing ? 'Bridging…' : 'Bridge now'}
              </button>

              {action.bridgeUrl && (
                <a
                  href={action.bridgeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-center text-xs text-ink-muted hover:text-accent"
                >
                  Open in Jumper instead ↗
                </a>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function SuccessView({
  chain, txHash, receiveLabel, onClose,
}: {
  chain: string
  txHash: string
  receiveLabel: string
  onClose: () => void
}) {
  return (
    <div className="space-y-4 text-center py-2">
      <div className="text-4xl">✓</div>
      <p className="text-ink-primary font-semibold">Bridge submitted</p>
      <p className="text-ink-muted text-sm">{receiveLabel}</p>
      <p className="text-ink-muted text-xs">Cross-chain delivery can take a few minutes.</p>
      <a
        href={explorerTxUrl(chain, txHash)}
        target="_blank"
        rel="noopener noreferrer"
        className="text-accent text-sm hover:underline break-all"
      >
        View on {chainLabel(chain)} ↗
      </a>
      <button type="button" onClick={onClose} className="btn-ghost border border-hairline w-full mt-2">
        Done
      </button>
    </div>
  )
}

function SolanaFallback({ action, onClose }: { action: DepositAction; onClose: () => void }) {
  return (
    <div className="space-y-4 text-center">
      <p className="text-ink-secondary text-sm">
        Solana bridges require an external bridge. Use the link below to move {action.amount} {action.symbol} to BNB Chain.
      </p>
      {action.bridgeUrl && (
        <a
          href={action.bridgeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block bg-neon-cyan text-[#04121A] font-semibold px-5 py-2.5 rounded-xl text-sm"
        >
          Bridge via deBridge ↗
        </a>
      )}
      <button type="button" onClick={onClose} className="btn-ghost border border-hairline w-full">
        Close
      </button>
    </div>
  )
}
