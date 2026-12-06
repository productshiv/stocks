// Run the Hedera DeFi agent (decide -> act -> audit) against a symbol's live signal,
// on the user's own auto-provisioned Hedera testnet wallet.
import { useEffect, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { invokeAgentTool, getHederaConfig, getHederaWallet, getHederaBalance, getAuditTopic, type HederaWallet, type AuditTopic } from '../../lib/agentApi'

import type { NavKey } from '../../lib/nav'

export default function HederaPanel({ onNavigate }: { onNavigate?: (key: NavKey) => void }) {
  const { user, googleAccessToken } = useAuth()
  const userId = user?.sub
  const signedIn = Boolean(userId)
  const [symbol, setSymbol] = useState('NVDAx')
  const [result, setResult] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const [operatorConfigured, setOperatorConfigured] = useState<boolean | null>(null)
  const [wallet, setWallet] = useState<HederaWallet | null>(null)
  const [walletBusy, setWalletBusy] = useState(false)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [audit, setAudit] = useState<AuditTopic | null>(null)

  useEffect(() => {
    void getHederaConfig().then(c => setOperatorConfigured(c.operatorConfigured)).catch(() => setOperatorConfigured(false))
    void getAuditTopic().then(setAudit).catch(() => setAudit(null))
  }, [])

  // Auto-provision / fetch the user's wallet once we know the operator is configured
  // and the user is signed in — no extra click.
  useEffect(() => {
    if (!operatorConfigured || !userId || wallet || walletBusy) return
    setWalletBusy(true); setWalletError(null)
    getHederaWallet({ userId, email: user?.email, accessToken: googleAccessToken })
      .then(setWallet)
      .catch(err => setWalletError(err instanceof Error ? err.message : 'failed'))
      .finally(() => setWalletBusy(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operatorConfigured, userId])

  // Load balance separately once we have an account id, so the slow mirror-node
  // lookup never delays showing the wallet card.
  useEffect(() => {
    const accountId = wallet?.accountId
    if (!accountId || wallet?.balance != null) return
    let active = true
    void getHederaBalance(accountId).then(balance => {
      if (active && balance != null) setWallet(w => (w ? { ...w, balance } : w))
    }).catch(() => {})
    return () => { active = false }
  }, [wallet?.accountId, wallet?.balance])

  return (
    <div className="space-y-4 text-sm">
      {audit?.topicId && (
        <div className="flex items-center justify-between gap-2 bg-surface-raised border border-hairline rounded-lg px-3 py-2">
          <span className="text-caption text-ink-secondary">Every agent action is notarized to Hedera HCS.</span>
          <button
            type="button"
            onClick={() => { sessionStorage.setItem('activityTab', 'agent'); onNavigate?.('activity') }}
            className="text-caption text-primary whitespace-nowrap"
          >
            Audit log →
          </button>
        </div>
      )}

      {/* Per-user Hedera wallet */}
      {operatorConfigured === false && (
        <div className="text-caption text-ink-muted bg-surface-raised border border-hairline rounded-lg p-3">
          Hedera wallets aren't configured on this server yet (needs a funding operator account).
        </div>
      )}
      {operatorConfigured && (
        wallet ? (
          <div className="bg-surface-raised border border-hairline rounded-xl p-3 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-mono text-ink-primary">{wallet.accountId}</span>
              <a href={wallet.hashscan} target="_blank" rel="noreferrer" className="text-caption text-primary">HashScan ↗</a>
            </div>
            <div className="text-caption font-mono text-ink-muted break-all">{wallet.evmAddress}</div>
            <div className="text-caption text-ink-secondary">Balance: {wallet.balance ?? 'loading…'}</div>
          </div>
        ) : (
          <div className="space-y-1">
            <button
              type="button"
              disabled={walletBusy || !signedIn}
              onClick={async () => {
                if (!userId) { setWalletError('Sign in first.'); return }
                setWalletBusy(true); setWalletError(null)
                try { setWallet(await getHederaWallet({ userId, email: user?.email, accessToken: googleAccessToken })) }
                catch (err) { setWalletError(err instanceof Error ? err.message : 'failed') }
                finally { setWalletBusy(false) }
              }}
              className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold disabled:opacity-40"
            >
              {walletBusy ? 'Loading your Hedera wallet…' : signedIn ? 'Set up my Hedera wallet' : 'Sign in to set up a wallet'}
            </button>
            {walletError && <div className="text-caption text-loss">{walletError}</div>}
          </div>
        )
      )}

      <div className="flex gap-2">
        <input value={symbol} onChange={e => setSymbol(e.target.value)} placeholder="Symbol e.g. NVDAx" className="flex-1 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm text-ink-primary outline-none focus:border-primary/40" />
        <button
          type="button"
          disabled={busy || !userId}
          onClick={async () => {
            if (!userId) return
            setBusy(true); setResult(null)
            try { setResult(await invokeAgentTool('hedera_defi_agent', userId, { symbol })) }
            catch (err) { setResult({ error: err instanceof Error ? err.message : 'failed' }) }
            finally { setBusy(false) }
          }}
          className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-40"
        >
          {busy ? 'Running…' : 'Run agent'}
        </button>
      </div>
      {result != null && (
        <pre className="bg-surface-raised border border-hairline rounded-lg p-2 text-[11px] font-mono overflow-x-auto max-h-80 overflow-y-auto">{JSON.stringify(result, null, 2)}</pre>
      )}
    </div>
  )
}
