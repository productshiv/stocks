// Chat with the in-browser local LLM (WebLLM). Runs on-device; drives the agent
// tools. Self-contained so it can live on the Agent page (left column) and the dock.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useLocalLlm, webgpuAvailable, type AgentEvent, type TradeProposal } from '../../hooks/useLocalLlm'
import { uniswapBuyUrl, uniswapSellUrl } from '../../lib/api'

interface ChatLine {
  role: 'user' | 'agent' | 'tool' | 'error' | 'proposal'
  text: string
  data?: unknown
  decision?: 'approved' | 'rejected'
}

const QUICK_PROMPTS = [
  'Summarize my portfolio',
  'What are the top movers right now?',
  'Propose buying $100 of AAPLx',
]

export default function ChatPanel() {
  const { user } = useAuth()
  const userId = user?.sub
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
          if (e.kind === 'proposal') return [...l, { role: 'proposal', text: e.text, data: e.data }]
          return [...l, { role: 'agent', text: e.text }]
        })
      })
    },
    [ask, load, status],
  )

  const decideProposal = useCallback((index: number, decision: 'approved' | 'rejected') => {
    setLines(l => l.map((line, i) => (i === index ? { ...line, decision } : line)))
  }, [])

  return (
    <div className="flex flex-col h-full min-h-0">
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {lines.length === 0 && (
          <div className="text-sm text-ink-muted space-y-3">
            {!webgpuAvailable() && (
              <p className="text-loss bg-loss-muted border border-loss/20 rounded-lg px-3 py-2">This browser has no WebGPU, so the local model can't run here. The quick actions below still work (they call the agent tools directly).</p>
            )}
          </div>
        )}
        {lines.map((l, i) => {
          if (l.role === 'proposal') {
            const p = l.data as TradeProposal
            const q = p?.quote
            const signUrl = q ? (q.side === 'sell' ? uniswapSellUrl(q.contract, q.chain) : uniswapBuyUrl(q.contract, q.chain)) : '#'
            return (
              <div key={i} className="text-sm border border-primary/25 bg-primary-muted/40 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-caption uppercase tracking-wide opacity-60">proposal</span>
                  {!p?.approved && <span className="text-caption text-loss">blocked by guardrail</span>}
                </div>
                <p className="text-ink-secondary">{l.text}</p>
                {l.decision === 'approved' ? (
                  <p className="text-caption text-primary">✓ You approved — opening the signing flow. You sign in your wallet; nothing is submitted for you.</p>
                ) : l.decision === 'rejected' ? (
                  <p className="text-caption text-ink-muted">✗ Rejected. Nothing was signed or sent.</p>
                ) : (
                  <div className="flex items-center gap-2 pt-1">
                    <a
                      href={p?.approved ? signUrl : undefined}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => { if (p?.approved) decideProposal(i, 'approved') }}
                      className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${p?.approved ? 'bg-primary text-primary-foreground' : 'bg-surface-muted text-ink-dim pointer-events-none'}`}
                    >
                      Approve &amp; sign
                    </a>
                    <button
                      type="button"
                      onClick={() => decideProposal(i, 'rejected')}
                      className="px-3 py-1.5 rounded-lg text-sm font-semibold border border-hairline text-ink-secondary hover:text-ink-primary"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            )
          }
          return (
            <div key={i} className={`text-sm ${l.role === 'user' ? 'text-ink-primary' : l.role === 'error' ? 'text-loss' : l.role === 'tool' ? 'text-ink-muted' : 'text-ink-secondary'}`}>
              <span className="text-caption uppercase tracking-wide mr-2 opacity-60">{l.role}</span>
              {l.text}
              {l.data != null && (
                <pre className="mt-1 bg-surface-raised border border-hairline rounded-lg p-2 text-[11px] font-mono overflow-x-auto max-h-40 overflow-y-auto">{JSON.stringify(l.data, null, 2)}</pre>
              )}
            </div>
          )
        })}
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
  )
}
