// The agent's live ENS identity + records, plus a resolve-any-name helper.
import { useEffect, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { getAgentIdentity, invokeAgentTool, type AgentIdentity } from '../../lib/agentApi'

export default function IdentityPanel() {
  const { user } = useAuth()
  const userId = user?.sub
  const [identity, setIdentity] = useState<AgentIdentity | null>(null)
  const [ensQuery, setEnsQuery] = useState('')
  const [ensResult, setEnsResult] = useState('')

  useEffect(() => {
    void getAgentIdentity().then(setIdentity).catch(() => setIdentity(null))
  }, [])

  return (
    <div className="space-y-4 text-sm">
      <div className="text-ink-secondary">The platform agent's own ENS identity — so other agents and apps can find, verify, and pay it. (Your personal sub-agent lives under Fleet.)</div>
      {identity ? (
        identity.name ? (
          <div className="bg-surface-raised border border-hairline rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-ink-primary break-all">{identity.name}</span>
              <span className="text-caption text-ink-muted">{identity.network}</span>
            </div>
            {identity.address && <div className="text-caption font-mono text-ink-muted break-all">{identity.address}</div>}
            {Object.entries(identity.records).map(([k, v]) => (
              <div key={k} className="text-caption"><span className="text-ink-muted">{k}: </span><span className="text-ink-secondary break-all">{v}</span></div>
            ))}
            {!identity.resolves && <div className="text-caption text-ink-muted">Name not resolving yet — set AGENT_ENS_NAME and records.</div>}
            {identity.registration?.configured && (
              <div className="pt-2 mt-1 border-t border-hairline space-y-1">
                <div className="flex items-center gap-2">
                  <span className={`text-caption font-semibold ${identity.registration.verified ? 'text-primary' : 'text-ink-muted'}`}>
                    ERC-8004 {identity.registration.verified ? '✓ verified' : 'unverified'}
                  </span>
                  {identity.registration.agentId && <span className="text-caption text-ink-muted">agent #{identity.registration.agentId}</span>}
                </div>
                {identity.registration.onchain?.owner && (
                  <div className="text-caption text-ink-muted break-all">owner: {identity.registration.onchain.owner}</div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="text-caption text-ink-muted bg-surface-raised border border-hairline rounded-lg p-3">The platform agent doesn't have its own ENS name yet. This is optional — set <span className="font-mono">AGENT_ENS_NAME</span> to an ENS name the platform controls (e.g. <span className="font-mono">cropsfi-agent.eth</span>) to publish it. Your own sub-agent, under Fleet, works without this.</div>
        )
      ) : (
        <div className="text-caption text-ink-muted">Loading identity…</div>
      )}

      <div className="space-y-2">
        <div className="text-caption text-ink-muted">Resolve any ENS name or address</div>
        <form
          onSubmit={async e => {
            e.preventDefault()
            if (!userId) { setEnsResult('Sign in first.'); return }
            setEnsResult('Resolving…')
            try {
              const r = await invokeAgentTool('resolve_ens', userId, { query: ensQuery })
              setEnsResult(JSON.stringify(r))
            } catch (err) { setEnsResult(err instanceof Error ? err.message : 'failed') }
          }}
          className="flex gap-2"
        >
          <input value={ensQuery} onChange={e => setEnsQuery(e.target.value)} placeholder="vitalik.eth or 0x…" className="flex-1 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm text-ink-primary outline-none focus:border-primary/40" />
          <button type="submit" className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold">Resolve</button>
        </form>
        {ensResult && <pre className="bg-surface-raised border border-hairline rounded-lg p-2 text-[11px] font-mono overflow-x-auto">{ensResult}</pre>}
      </div>
    </div>
  )
}
