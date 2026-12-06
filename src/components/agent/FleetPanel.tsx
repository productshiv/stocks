// Register a skill-scoped sub-agent under the platform's ENS namespace (gasless).
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { getSubnameConfig, registerSubAgent, getMySubAgent, type SubnameConfig, type SubAgent, type SubnameSkill } from '../../lib/agentApi'

// Compact multi-select dropdown for choosing an agent's skills.
function SkillSelect({ options, selected, onToggle }: { options: SubnameSkill[]; selected: Set<string>; onToggle: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const chosen = options.filter(o => selected.has(o.id))
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm text-left outline-none focus:border-primary/40"
      >
        <span className={chosen.length ? 'text-ink-primary truncate' : 'text-ink-muted'}>
          {chosen.length ? chosen.map(o => o.label).join(', ') : 'Choose skills…'}
        </span>
        <span className="text-ink-muted shrink-0">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-full bg-surface-raised border border-hairline rounded-xl p-1 shadow-xl max-h-64 overflow-y-auto">
          {options.map(s => (
            <button
              key={s.id}
              type="button"
              onClick={() => onToggle(s.id)}
              className="w-full flex items-start gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-muted text-left"
            >
              <input type="checkbox" readOnly checked={selected.has(s.id)} className="mt-0.5 accent-[var(--color-primary)]" />
              <span className="text-caption"><span className="text-ink-primary font-semibold">{s.label}</span> <span className="text-ink-muted">— {s.description}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function FleetPanel() {
  const { user, googleAccessToken } = useAuth()
  const signedIn = Boolean(user?.sub)
  const auth = user?.sub ? { userId: user.sub, email: user.email, accessToken: googleAccessToken } : null
  const [subConfig, setSubConfig] = useState<SubnameConfig | null>(null)
  const [myAgent, setMyAgent] = useState<(SubAgent & { label: string }) | null>(null)
  const [label, setLabel] = useState('')
  const [skills, setSkills] = useState<Set<string>>(new Set())
  const [registering, setRegistering] = useState(false)
  const [regError, setRegError] = useState<string | null>(null)
  const [regResult, setRegResult] = useState<SubAgent | null>(null)

  useEffect(() => {
    void getSubnameConfig().then(setSubConfig).catch(() => setSubConfig(null))
  }, [])

  useEffect(() => {
    if (auth && myAgent === null && !regResult) {
      void getMySubAgent(auth).then(a => { if (a) setMyAgent(a) }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.userId, auth?.accessToken, myAgent, regResult])

  const toggleSkill = useCallback((id: string) => {
    setSkills(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }, [])

  const existing = regResult ?? myAgent

  return (
    <div className="space-y-4 text-sm">
      {!subConfig && <div className="text-caption text-ink-muted">Loading…</div>}

      {subConfig && !subConfig.configured && (
        <div className="text-caption text-ink-muted bg-surface-raised border border-hairline rounded-lg p-3">
          Sub-agent registration isn't configured on this server yet (needs a parent ENS name + Namespace key).
        </div>
      )}

      {subConfig?.configured && existing ? (
        <div className="bg-surface-raised border border-hairline rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-ink-primary break-all">{existing.name}</span>
            <span className="text-caption text-ink-muted">{existing.network}</span>
          </div>
          <div className="text-caption text-primary">✓ Your sub-agent is live on ENS</div>
          {Object.entries(existing.records).map(([k, v]) => (
            <div key={k} className="text-caption"><span className="text-ink-muted">{k}: </span><span className="text-ink-secondary break-all">{v}</span></div>
          ))}
          <button
            type="button"
            onClick={() => { setRegResult(null); setMyAgent(null); setLabel(''); setSkills(new Set()) }}
            className="text-caption text-ink-muted underline"
          >
            Register another
          </button>
        </div>
      ) : subConfig?.configured ? (
        <form
          onSubmit={async e => {
            e.preventDefault()
            if (!auth) { setRegError('Sign in first.'); return }
            setRegistering(true); setRegError(null)
            try {
              const r = await registerSubAgent(auth, { label, skills: [...skills] })
              setRegResult(r)
            } catch (err) {
              setRegError(err instanceof Error ? err.message : 'registration failed')
            } finally { setRegistering(false) }
          }}
          className="space-y-4"
        >
          <div className="space-y-1">
            <div className="text-caption text-ink-muted">Your sub-agent name</div>
            <div className="flex items-center gap-1.5">
              <input
                value={label}
                onChange={e => setLabel(e.target.value.toLowerCase())}
                placeholder="alex"
                className="flex-1 min-w-0 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm text-ink-primary outline-none focus:border-primary/40"
              />
              <span className="text-sm font-mono text-ink-muted shrink-0">.{subConfig.parent}</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-caption text-ink-muted">Skills (shape how your agent trades)</div>
            <SkillSelect options={subConfig.skills} selected={skills} onToggle={toggleSkill} />
          </div>

          {regError && <div className="text-caption text-loss bg-loss-muted border border-loss/20 rounded-lg px-3 py-2">{regError}</div>}

          <button
            type="submit"
            disabled={registering || !label.trim() || !signedIn}
            className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold disabled:opacity-40"
          >
            {registering ? 'Registering…' : signedIn ? `Register ${label || 'name'}.${subConfig.parent}` : 'Sign in to register'}
          </button>
        </form>
      ) : null}
    </div>
  )
}
