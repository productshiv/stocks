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
  const blockDismiss = executing || Boolean(error)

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
    setStatus('Unlocking wallet…')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available')
      const share = await decrypt(enc, password)
      setStatus('Submitting on ' + chainLabel(action.sourceChain) + '…')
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
          if (s === 'pending') {
            setStatus('Confirming on ' + chainLabel(action.sourceChain) + ' — cross-chain delivery can take a few minutes after this…')
          }
        },
      })
      setTxHash(result.transactionHash)
      window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
      onSuccess?.()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bridge failed'
      setError(
        msg.includes('still processing')
          ? msg
          : `${msg} Your ${action.amount} ${action.symbol} is still on ${chainLabel(action.sourceChain)} — you can retry.`,
      )
      setStatus('')
      sessionStorage.removeItem(`bridge-dismissed-${action.id}`)
      window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
    } finally {
      setExecuting(false)
    }
  }

  function receiveLabel(): string {
    if (quote?.toAmountUsd) {
      const usd = parseFloat(quote.toAmountUsd)
      if (usd > 0.01) return `~${formatUsd(usd)} USDC on BNB Chain`
    }
    if (quote?.toAmountHuman && parseFloat(quote.toAmountHuman) > 0.0001) {
      return `${quote.toAmountHuman} USDC on BNB Chain`
    }
    return `~${action.amount} USDC on BNB Chain`
  }

  function handleBackdropClick() {
    if (blockDismiss) return
    onClose()
  }

  return createPortal(
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[70] p-4 animate-fade-in"
      onClick={handleBackdropClick}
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
            onClick={() => { if (!blockDismiss) onClose() }}
            disabled={blockDismiss}
            className="text-ink-muted hover:text-ink-primary disabled:opacity-30 w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            ✕
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {txHash ? (
            <SuccessView
              chain={action.sourceChain}
              txHash={txHash}
              receiveLabel={receiveLabel()}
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
                    {receiveLabel()}
                  </span>
                </div>
                {quote?.tool && (
                  <p className="text-ink-muted text-[11px]">Route via {quote.tool}</p>
                )}
              </div>

              <p className="text-ink-muted text-xs leading-relaxed">
                Step 1 signs on {chainLabel(action.sourceChain)} (gas sponsored). Step 2 delivers USDC on BNB Chain — usually 2–10 minutes via the bridge. You can close this after step 1 confirms.
              </p>

              <div>
                <label className="text-ink-secondary text-xs font-medium mb-1.5 block">Wallet password</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  disabled={executing}
                  className="w-full bg-surface-raised border border-hairline rounded-xl px-4 py-2.5 text-ink-primary text-sm focus:outline-none focus:border-primary/50 disabled:opacity-50"
                />
              </div>

              {error && (
                <div className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2 space-y-2">
                  <p>{error}</p>
                  <p className="text-ink-muted text-xs">Funds remain on {chainLabel(action.sourceChain)} until the bridge succeeds.</p>
                </div>
              )}

              {status && (
                <p className="text-primary text-sm text-center leading-relaxed">{status}</p>
              )}

              <button
                type="button"
                onClick={() => { void handleBridge() }}
                disabled={executing || !password || !quote?.transactionRequest}
                className="w-full bg-gain hover:bg-gain/90 disabled:opacity-40 text-[#04140C] font-semibold py-3 rounded-xl transition-all"
              >
                {executing ? 'Bridging…' : error ? 'Try again' : 'Bridge now'}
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
      <p className="text-ink-primary font-semibold">Bridge started on {chainLabel(chain)}</p>
      <p className="text-ink-muted text-sm">{receiveLabel}</p>
      <p className="text-ink-muted text-xs leading-relaxed">
        Source transaction confirmed. USDC on BNB Chain typically arrives in 2–10 minutes — refresh your portfolio to check.
      </p>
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
