// Agent dock — the agentic control surface. A self-contained slide-over so it
// doesn't disturb app routing. Four tabs:
//   Chat     — in-browser local LLM (WebLLM) driving the agent tools, on-device.
//   Connect  — mint an agent token; server-side MCP URL for external agents.
//   Identity — the agent's live ENS identity + records; ENS resolver.
//   Hedera   — run the Hedera DeFi agent (decide -> act -> audit).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useLocalLlm, webgpuAvailable, type AgentEvent } from '../hooks/useLocalLlm'
import {
  invokeAgentTool,
  mintAgentToken,
  getAgentIdentity,
  getSubnameConfig,
  registerSubAgent,
  getMySubAgent,
  type AgentIdentity,
  type SubnameConfig,
  type SubAgent,
} from '../lib/agentApi'

type Tab = 'chat' | 'connect' | 'identity' | 'fleet' | 'hedera'

interface ChatLine {
  role: 'user' | 'agent' | 'tool' | 'error'
  text: string
  data?: unknown
}

const QUICK_PROMPTS = [
  'Summarize my portfolio',
  'What are the top movers right now?',
  'Propose buying $100 of AAPLx',
]

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
        active ? 'bg-primary-muted text-primary' : 'text-ink-muted hover:text-ink-primary'
      }`}
    >
      {children}
    </button>
  )
}

function CodeRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="space-y-1">
      <div className="text-caption text-ink-muted">{label}</div>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate bg-surface-raised border border-hairline rounded-lg px-2.5 py-1.5 text-xs font-mono text-ink-secondary">
          {value}
        </code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(value)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
          className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-primary/30 bg-primary-muted text-primary font-semibold"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

export default function AgentDock() {
  const { user, googleAccessToken } = useAuth()
  const userId = user?.sub
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('chat')

  // Chat
  const { status, progress, progressText, load, ask } = useLocalLlm(userId)
  const [lines, setLines] = useState<ChatLine[]>([])
  const [input, setInput] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [lines])

  const runPrompt = useCallback(
    async (prompt: string) => {
      if (!prompt.trim()) return
      setLines(l => [...l, { role: 'user', text: prompt }])
      setInput('')
      if (status !== 'ready') { await load() }
      await ask(prompt, (e: AgentEvent) => {
        setLines(l => {
          if (e.kind === 'tool') return [...l, { role: 'tool', text: `calling ${e.text}…`, data: e.data }]
          if (e.kind === 'tool-result') return [...l, { role: 'tool', text: `${e.text} returned`, data: e.data }]
          if (e.kind === 'error') return [...l, { role: 'error', text: e.text }]
          return [...l, { role: 'agent', text: e.text }]
        })
      })
    },
    [ask, load, status],
  )

  // Connect / MCP
  const [token, setToken] = useState<string | null>(null)
  const mcpUrl = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp'
  const [minting, setMinting] = useState(false)

  // Identity / ENS
  const [identity, setIdentity] = useState<AgentIdentity | null>(null)
  const [ensQuery, setEnsQuery] = useState('')
  const [ensResult, setEnsResult] = useState<string>('')

  // Fleet / sub-agent subnames
  const [subConfig, setSubConfig] = useState<SubnameConfig | null>(null)
  const [myAgent, setMyAgent] = useState<(SubAgent & { label: string }) | null>(null)
  const [label, setLabel] = useState('')
  const [skills, setSkills] = useState<Set<string>>(new Set())
  const [registering, setRegistering] = useState(false)
  const [regError, setRegError] = useState<string | null>(null)
  const [regResult, setRegResult] = useState<SubAgent | null>(null)

  // Hedera
  const [hederaSymbol, setHederaSymbol] = useState('NVDAx')
  const [hederaResult, setHederaResult] = useState<unknown>(null)
  const [hederaBusy, setHederaBusy] = useState(false)

  useEffect(() => {
    if (open && tab === 'identity' && !identity) {
      void getAgentIdentity().then(setIdentity).catch(() => setIdentity(null))
    }
  }, [open, tab, identity])

  useEffect(() => {
    if (open && tab === 'fleet' && !subConfig) {
      void getSubnameConfig().then(setSubConfig).catch(() => setSubConfig(null))
    }
  }, [open, tab, subConfig])

  useEffect(() => {
    if (open && tab === 'fleet' && googleAccessToken && myAgent === null && !regResult) {
      void getMySubAgent(googleAccessToken).then(a => { if (a) setMyAgent(a) }).catch(() => {})
    }
  }, [open, tab, googleAccessToken, myAgent, regResult])

  const toggleSkill = useCallback((id: string) => {
    setSkills(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }, [])

  if (!userId) return null

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-24 lg:bottom-6 right-5 z-[70] px-4 py-3 rounded-full bg-primary text-primary-foreground font-semibold text-sm shadow-card-hover hover:brightness-110 transition-all"
        >
          Agent
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-[75] flex justify-end">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="relative w-full max-w-[440px] h-full bg-surface-card border-l border-hairline flex flex-col shadow-card-hover animate-slide-up">
            <header className="flex items-center justify-between px-4 py-3 border-b border-hairline">
              <div>
                <div className="text-sm font-semibold text-ink-primary">Stonks Agent</div>
                <div className="text-caption text-ink-muted">Local LLM · MCP · ENS · Hedera</div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-ink-muted hover:text-ink-primary text-lg leading-none px-2">×</button>
            </header>

            <nav className="flex items-center gap-1 px-3 py-2 border-b border-hairline">
              <Pill active={tab === 'chat'} onClick={() => setTab('chat')}>Chat</Pill>
              <Pill active={tab === 'connect'} onClick={() => setTab('connect')}>Connect</Pill>
              <Pill active={tab === 'identity'} onClick={() => setTab('identity')}>Identity</Pill>
              <Pill active={tab === 'fleet'} onClick={() => setTab('fleet')}>Fleet</Pill>
              <Pill active={tab === 'hedera'} onClick={() => setTab('hedera')}>Hedera</Pill>
            </nav>

            {tab === 'chat' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                  {lines.length === 0 && (
                    <div className="text-sm text-ink-muted space-y-3">
                      <p>A small language model runs entirely in your browser — your prompts, portfolio, and keys never leave this device. It can read the market and your portfolio, and propose guarded trades you sign on-device.</p>
                      {!webgpuAvailable() && (
                        <p className="text-loss bg-loss-muted border border-loss/20 rounded-lg px-3 py-2">This browser has no WebGPU, so the local model can't run here. The quick actions below still work (they call the agent tools directly).</p>
                      )}
                    </div>
                  )}
                  {lines.map((l, i) => (
                    <div key={i} className={`text-sm ${l.role === 'user' ? 'text-ink-primary' : l.role === 'error' ? 'text-loss' : l.role === 'tool' ? 'text-ink-muted' : 'text-ink-secondary'}`}>
                      <span className="text-caption uppercase tracking-wide mr-2 opacity-60">{l.role}</span>
                      {l.text}
                      {l.data != null && (
                        <pre className="mt-1 bg-surface-raised border border-hairline rounded-lg p-2 text-[11px] font-mono overflow-x-auto max-h-40 overflow-y-auto">{JSON.stringify(l.data, null, 2)}</pre>
                      )}
                    </div>
                  ))}
                  {(status === 'loading' || status === 'thinking') && (
                    <div className="text-caption text-ink-muted">
                      {status === 'loading' ? `Loading model ${(progress * 100).toFixed(0)}% — ${progressText}` : 'Thinking…'}
                    </div>
                  )}
                </div>

                <div className="px-3 pb-2 flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map(p => (
                    <button key={p} type="button" onClick={() => void runPrompt(p)} className="text-xs px-2.5 py-1 rounded-lg border border-hairline text-ink-muted hover:text-ink-primary">{p}</button>
                  ))}
                </div>
                <form
                  onSubmit={e => { e.preventDefault(); void runPrompt(input) }}
                  className="flex items-center gap-2 p-3 border-t border-hairline"
                >
                  <input
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    placeholder={status === 'ready' ? 'Ask the agent…' : 'Ask — the model loads on first use'}
                    className="flex-1 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm text-ink-primary outline-none focus:border-primary/40"
                  />
                  <button type="submit" disabled={status === 'thinking' || status === 'loading'} className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-40">Send</button>
                </form>
              </div>
            )}

            {tab === 'connect' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
                <p className="text-ink-secondary">Connect any external agent (Claude, Cursor, …) to your account over MCP. Add the URL, then paste the token. The agent acts only within your account and within spending guardrails.</p>
                <CodeRow label="MCP Server URL" value={mcpUrl} />
                {token ? (
                  <CodeRow label="Agent token (Authorization: Bearer …)" value={token} />
                ) : (
                  <button
                    type="button"
                    disabled={minting}
                    onClick={async () => {
                      if (!googleAccessToken) { setToken(null); return }
                      setMinting(true)
                      try { const r = await mintAgentToken(googleAccessToken); setToken(r.token) } finally { setMinting(false) }
                    }}
                    className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold"
                  >
                    {minting ? 'Minting…' : googleAccessToken ? 'Generate agent token' : 'Sign in to generate token'}
                  </button>
                )}
                <div className="text-caption text-ink-muted">
                  The token maps to your Google identity server-side. Rotate it any time by generating a new one. Keep it secret.
                </div>
              </div>
            )}

            {tab === 'identity' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
                <div className="space-y-1">
                  <div className="text-ink-secondary">The agent's on-chain identity via ENS — so other agents and apps can find, verify, and pay it.</div>
                </div>
                {identity ? (
                  identity.name ? (
                    <div className="bg-surface-raised border border-hairline rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-ink-primary">{identity.name}</span>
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
                    <div className="text-caption text-ink-muted bg-surface-raised border border-hairline rounded-lg p-3">No agent ENS name configured. Set AGENT_ENS_NAME (and records) to publish the agent's identity.</div>
                  )
                ) : (
                  <div className="text-caption text-ink-muted">Loading identity…</div>
                )}

                <div className="space-y-2">
                  <div className="text-caption text-ink-muted">Resolve any ENS name or address</div>
                  <form
                    onSubmit={async e => {
                      e.preventDefault()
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
            )}

            {tab === 'fleet' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
                <p className="text-ink-secondary">
                  Spin up your own sub-agent under our ENS namespace — a named, verifiable identity with the skills you choose. Registration is gasless.
                </p>

                {!subConfig && <div className="text-caption text-ink-muted">Loading…</div>}

                {subConfig && !subConfig.configured && (
                  <div className="text-caption text-ink-muted bg-surface-raised border border-hairline rounded-lg p-3">
                    Sub-agent registration isn't configured on this server yet (needs a parent ENS name + Namespace key).
                  </div>
                )}

                {subConfig?.configured && (regResult || myAgent) ? (
                  <div className="bg-surface-raised border border-hairline rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-ink-primary break-all">{(regResult ?? myAgent)!.name}</span>
                      <span className="text-caption text-ink-muted">{(regResult ?? myAgent)!.network}</span>
                    </div>
                    <div className="text-caption text-primary">✓ Your sub-agent is live on ENS</div>
                    {Object.entries((regResult ?? myAgent)!.records).map(([k, v]) => (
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
                      if (!googleAccessToken) { setRegError('Sign in first.'); return }
                      setRegistering(true); setRegError(null)
                      try {
                        const r = await registerSubAgent(googleAccessToken, { label, skills: [...skills] })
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
                      <div className="space-y-1.5">
                        {subConfig.skills.map(s => (
                          <label key={s.id} className="flex items-start gap-2 cursor-pointer">
                            <input type="checkbox" checked={skills.has(s.id)} onChange={() => toggleSkill(s.id)} className="mt-0.5 accent-[var(--color-primary)]" />
                            <span className="text-caption"><span className="text-ink-primary font-semibold">{s.label}</span> <span className="text-ink-muted">— {s.description}</span></span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {regError && <div className="text-caption text-loss bg-loss-muted border border-loss/20 rounded-lg px-3 py-2">{regError}</div>}

                    <button
                      type="submit"
                      disabled={registering || !label.trim() || !googleAccessToken}
                      className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold disabled:opacity-40"
                    >
                      {registering ? 'Registering…' : googleAccessToken ? `Register ${label || 'name'}.${subConfig.parent}` : 'Sign in to register'}
                    </button>
                    <div className="text-caption text-ink-muted">
                      Gasless — issued offchain under our namespace. Your agent stays self-custodial: it proposes trades within a guardrail, you sign on-device.
                    </div>
                  </form>
                ) : null}
              </div>
            )}

            {tab === 'hedera' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
                <p className="text-ink-secondary">The Hedera DeFi agent runs a decide → act → audit loop: it reads a live signal, decides, executes a DeFi action on Hedera testnet, and logs the decision to HCS.</p>
                <div className="flex gap-2">
                  <input value={hederaSymbol} onChange={e => setHederaSymbol(e.target.value)} placeholder="Symbol e.g. NVDAx" className="flex-1 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm text-ink-primary outline-none focus:border-primary/40" />
                  <button
                    type="button"
                    disabled={hederaBusy}
                    onClick={async () => {
                      setHederaBusy(true); setHederaResult(null)
                      try { setHederaResult(await invokeAgentTool('hedera_defi_agent', userId, { symbol: hederaSymbol })) }
                      catch (err) { setHederaResult({ error: err instanceof Error ? err.message : 'failed' }) }
                      finally { setHederaBusy(false) }
                    }}
                    className="px-3 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-40"
                  >
                    {hederaBusy ? 'Running…' : 'Run agent'}
                  </button>
                </div>
                {hederaResult != null && (
                  <pre className="bg-surface-raised border border-hairline rounded-lg p-2 text-[11px] font-mono overflow-x-auto max-h-80 overflow-y-auto">{JSON.stringify(hederaResult, null, 2)}</pre>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  )
}
