// Run the Hedera DeFi agent (decide -> act -> audit) against a symbol's live signal.
import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { invokeAgentTool } from '../../lib/agentApi'

export default function HederaPanel() {
  const { user } = useAuth()
  const userId = user?.sub
  const [symbol, setSymbol] = useState('NVDAx')
  const [result, setResult] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  return (
    <div className="space-y-4 text-sm">
      <p className="text-ink-secondary">The Hedera DeFi agent runs a decide → act → audit loop: it reads a live signal, decides, executes a DeFi action on Hedera testnet, and logs the decision to HCS.</p>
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
