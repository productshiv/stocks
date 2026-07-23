import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../contexts/AuthContext'
import { decrypt } from '../lib/crypto'
import {
  fetchBridgeQuote,
  executeBridge,
  warmWalletSession,
  formatUsd,
  checkBridgeProgress,
} from '../lib/api'
import { getEvmAddress } from '../lib/wallets'
import { chainLabel } from '../lib/chains'
import { useAppConfig } from '../contexts/ConfigContext'
import { CHAIN_LOGOS } from '../lib/logos'
import type { DepositAction, BridgeQuoteResponse } from '../types'
import { DEPOSIT_REFRESH_EVENT, dispatchBridgeProgressRefresh } from '../lib/depositEvents'
import { saveBridgeProgress } from '../lib/bridgeProgress'

interface BridgeModalProps {
  action: DepositAction
  onClose: () => void
  onSuccess?: (txHash: string) => void
}

export default function BridgeModal({ action, onClose, onSuccess }: BridgeModalProps) {
  const { wallets, walletBackup } = useAuth()
  const { activeChain } = useAppConfig()
  const evmAddress = getEvmAddress(wallets)

  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(true)
  const [executing, setExecuting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [quote, setQuote] = useState<BridgeQuoteResponse | null>(null)
  const [status, setStatus] = useState('')

  const isSolana = action.sourceChain === 'solana-mainnet'
  const destChain = action.destChain ?? quote?.destChain ?? activeChain
  const destLabel = chainLabel(destChain)
  const isBscSource = action.sourceChain === 'bsc-mainnet'
  const modalTitle = `Bridge to ${destLabel}`
  const blockDismiss = executing && !submitted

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
      destChain: action.destChain,
    })
      .then(q => setQuote(q))
      .catch(err => setError(err instanceof Error ? err.message : 'Could not load bridge quote'))
      .finally(() => setLoading(false))
  }, [action, evmAddress, isSolana])

  async function handleBridge() {
    if (!evmAddress || !walletBackup) {
      setError('Bridge not ready')
      return
    }
    setExecuting(true)
    setError('')
    setStatus('Refreshing bridge route…')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available')
      const share = await decrypt(enc, password)

      const freshQuote = await fetchBridgeQuote({
        sourceChain: action.sourceChain,
        symbol: action.symbol,
        amount: action.amount,
        amountRaw: action.amountRaw,
        walletAddress: evmAddress,
        actionId: action.id,
        destChain: action.destChain,
      })
      if (!freshQuote.transactionRequest) {
        throw new Error('No bridge route available — try again or use Jumper.')
      }
      setQuote(freshQuote)

      setStatus('Submitting on ' + chainLabel(action.sourceChain) + '…')
      setSubmitted(true)
      const result = await executeBridge({
        clientId: walletBackup.clientId,
        share,
        sourceChain: action.sourceChain,
        walletAddress: evmAddress,
        amount: action.amount,
        transactionRequest: freshQuote.transactionRequest,
        approvalAddress: freshQuote.approvalAddress,
        sellToken: freshQuote.sellToken,
        sellAmountRaw: freshQuote.sellAmountRaw,
        actionId: action.id,
        onProgress: s => {
          if (s === 'pending') {
            setStatus('Confirming on ' + chainLabel(action.sourceChain) + ' — cross-chain delivery can take a few minutes after this…')
          }
        },
      })
      saveBridgeProgress({
        sourceChain: action.sourceChain,
        destChain: action.destChain ?? freshQuote.destChain,
        symbol: action.symbol,
        amount: action.amount,
        sourceTxHash: result.transactionHash,
        startedAt: new Date().toISOString(),
      })
      dispatchBridgeProgressRefresh()
      window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
      onSuccess?.(result.transactionHash)
    } catch (err) {
      const progress = evmAddress
        ? await checkBridgeProgress(evmAddress, action.amount, {
          destChain: action.destChain ?? undefined,
          sourceChain: action.sourceChain,
        }).catch(() => null)
        : null
      if (progress?.complete) {
        saveBridgeProgress({
          sourceChain: action.sourceChain,
          destChain: action.destChain ?? undefined,
          symbol: action.symbol,
          amount: action.amount,
          sourceTxHash: null,
          startedAt: new Date().toISOString(),
        })
        dispatchBridgeProgressRefresh()
        window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
        onSuccess?.('0x')
        return
      }

      const msg = err instanceof Error ? err.message : 'Bridge failed'
      const isSlowConfirm = msg.includes('slow') || msg.includes('still processing') || msg.includes('Timed out')
      setError(
        isSlowConfirm
          ? `${msg} Check your portfolio — USDC may already be on ${destLabel}.`
          : `${msg} Your ${action.amount} ${action.symbol} may still be on ${chainLabel(action.sourceChain)} — check portfolio before retrying.`,
      )
      setStatus('')
      setSubmitted(false)
      sessionStorage.removeItem(`bridge-dismissed-${action.id}`)
      window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
    } finally {
      setExecuting(false)
    }
  }

  function receiveLabel(): string {
    const labelChain = quote?.destChain ?? action.destChain ?? destChain
    const chainName = chainLabel(labelChain)
    if (quote?.toAmountUsd) {
      const usd = parseFloat(quote.toAmountUsd)
      if (usd > 0.01) return `~${formatUsd(usd)} USDC on ${chainName}`
    }
    if (quote?.toAmountHuman && parseFloat(quote.toAmountHuman) > 0.0001) {
      return `${quote.toAmountHuman} USDC on ${chainName}`
    }
    return `~${action.amount} USDC on ${chainName}`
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
            <h2 className="text-ink-primary font-bold text-lg font-display">{modalTitle}</h2>
            <p className="text-ink-muted text-xs mt-0.5">
              {isBscSource ? 'Signed in-app — needs a little BNB for gas on BNB Chain' : 'Move funds — signed in-app'}
            </p>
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
          {isSolana ? (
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
                    {CHAIN_LOGOS[destChain] && (
                      <img src={CHAIN_LOGOS[destChain]} alt="" className="w-4 h-4 rounded-full" />
                    )}
                    {receiveLabel()}
                  </span>
                </div>
                {quote?.tool && (
                  <p className="text-ink-muted text-[11px]">Route via {quote.tool}</p>
                )}
              </div>

              <p className="text-ink-muted text-xs leading-relaxed">
                Step 1 signs on {chainLabel(action.sourceChain)}
                {isBscSource ? ' (you pay BNB gas)' : ' (gas sponsored)'}.
                Step 2 delivers USDC on {destLabel} — usually 2–10 minutes via the bridge.
                {submitted
                  ? ' You can close this window — we track delivery on your portfolio.'
                  : ' You can close after step 1 submits.'}
              </p>

              <div>
                <label className="text-ink-secondary text-xs font-medium mb-1.5 block">Wallet password</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && password && quote?.transactionRequest && !executing) {
                      void handleBridge()
                    }
                  }}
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

              {submitted && (
                <button
                  type="button"
                  onClick={() => {
                    saveBridgeProgress({
                      sourceChain: action.sourceChain,
                      destChain: action.destChain ?? undefined,
                      symbol: action.symbol,
                      amount: action.amount,
                      sourceTxHash: null,
                      startedAt: new Date().toISOString(),
                    })
                    dispatchBridgeProgressRefresh()
                    window.dispatchEvent(new Event(DEPOSIT_REFRESH_EVENT))
                    onClose()
                  }}
                  className="w-full btn-ghost border border-hairline text-sm"
                >
                  Close — track on portfolio
                </button>
              )}

              <button
                type="button"
                onClick={() => { void handleBridge() }}
                disabled={executing || !password || !quote?.transactionRequest}
                className="w-full bg-gain hover:bg-gain/90 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-all"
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

function SolanaFallback({ action, onClose }: { action: DepositAction; onClose: () => void }) {
  return (
    <div className="space-y-4 text-center">
      <p className="text-ink-secondary text-sm">
        Solana bridges require an external bridge. Use the link below to move {action.amount} {action.symbol} to Ethereum.
      </p>
      {action.bridgeUrl && (
        <a
          href={action.bridgeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block bg-primary text-primary-foreground font-semibold px-5 py-2.5 rounded-xl text-sm"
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
