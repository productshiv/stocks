// In-browser local LLM agent (WebLLM / WebGPU). The model runs entirely in the
// browser — no prompt, portfolio, or key ever leaves the device. It drives the
// Cropsfi agent tools through a strict JSON tool-calling loop against /api/agent/*.
import { useCallback, useRef, useState } from 'react'
import type { MLCEngine, InitProgressReport } from '@mlc-ai/web-llm'
import { getAgentTools, invokeAgentTool, type AgentToolSpec } from '../lib/agentApi'

/** Small, capable instruction model — a few hundred MB, cached after first load. */
const MODEL_ID = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'

export type LlmStatus = 'idle' | 'loading' | 'ready' | 'thinking' | 'unsupported' | 'error'

export interface AgentEvent {
  kind: 'thought' | 'tool' | 'tool-result' | 'final' | 'error' | 'proposal'
  text: string
  data?: unknown
}

/** A trade proposal the user can approve (sign on-device) or reject, surfaced to the UI. */
export interface TradeProposal {
  approved: boolean
  reason: string
  quote: { symbol: string; side: 'buy' | 'sell'; chain: string; contract: string; fromAmount: string; toAmount: string; toAmountHuman?: string; toAmountUsd?: string | null; provider?: string }
}

export function webgpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

function buildSystemPrompt(tools: AgentToolSpec[]): string {
  const lines = tools.map(t => `- ${t.function.name}: ${t.function.description} | args schema: ${JSON.stringify(t.function.parameters.properties ?? {})}`)
  return [
    'You are the Cropsfi trading agent. You help the user understand the market and manage their tokenized-stock portfolio.',
    'You act ONLY on real data returned by tools. Never invent balances, prices, holdings or results. If you have not yet called the relevant tool, call it first.',
    'To call a tool, reply with ONLY this JSON on a single line:',
    '{"action":"call","tool":"get_portfolio","args":{}}',
    'After you have the data you need, reply with ONLY this JSON, putting a plain-language answer in message:',
    '{"action":"final","message":"your answer here in plain words"}',
    'The message value must be plain prose for the user: real sentences, no JSON, no braces, no angle brackets, no placeholders, no code.',
    'Questions about "my portfolio", holdings, balances or net worth REQUIRE calling get_portfolio first — do not answer them from memory.',
    'Never trade without using propose_trade (it enforces spending guardrails and the user signs on-device).',
    'When you write the final message, use the exact numbers from the latest tool observation. Never reuse numbers from these instructions.',
    'Available tools:',
    ...lines,
    'Rules: output strictly one JSON object, no prose outside JSON, no markdown fences.',
  ].join('\n')
}

/** Walk from `start` ('{') returning the balanced-brace substring, respecting strings. */
function balancedSlice(text: string, start: number): string | null {
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

function cleanMessage(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\t/g, ' ')
    .replace(/"?\s*\}*\s*$/, '')
    .replace(/^[<"'\s]+/, '') // strip leading < " ' placeholder wrappers
    .replace(/[>"'\s]+$/, '') // strip trailing > " '
    .trim()
}

/**
 * Parse the model's reply. Strict JSON first; if that fails (small models often
 * emit a "final" whose message contains unescaped quotes/braces), fall back to a
 * lenient regex so we never surface raw JSON to the user.
 */
function parseAgentReply(raw: string): { action?: string; tool?: string; args?: Record<string, unknown>; message?: string } | null {
  const text = raw.replace(/```(?:json)?/gi, '').trim()
  const start = text.indexOf('{')
  if (start < 0) return null

  const balanced = balancedSlice(text, start)
  if (balanced) {
    try { return JSON.parse(balanced) } catch { /* fall through to lenient */ }
  }

  const action = /"action"\s*:\s*"(call|final)"/i.exec(text)?.[1]?.toLowerCase()
  // The explicit action wins. Only guess from the presence of "tool"/"message"
  // keys when no action was stated (a final message may itself mention a tool).
  const isFinal = action === 'final' || (!action && /"message"\s*:/.test(text))
  const isCall = action === 'call' || (!action && !isFinal && /"tool"\s*:/.test(text))

  if (isCall) {
    const tool = /"tool"\s*:\s*"([^"]+)"/.exec(text)?.[1]
    let args: Record<string, unknown> = {}
    const argsRaw = /"args"\s*:\s*(\{[\s\S]*?\})/.exec(text)?.[1]
    if (argsRaw) { try { args = JSON.parse(argsRaw) } catch { /* ignore bad args */ } }
    if (tool) return { action: 'call', tool, args }
  }
  if (isFinal) {
    const m = /"message"\s*:\s*"([\s\S]*)$/.exec(text)
    return { action: 'final', message: m ? cleanMessage(m[1]) : text }
  }
  return null
}

/** Build the user-facing portfolio summary deterministically from the tool result.
 * The 1B model mangles numbers and copies prompt placeholders, so for get_portfolio
 * we answer from the data directly instead of asking it to paraphrase. */
function formatPortfolioFinal(result: unknown): string | null {
  const p = result as { totalUsd?: number; holdings?: Array<{ symbol?: string; balance?: string; valueUsd?: number | null; chain?: string }> } | null
  if (!p || !Array.isArray(p.holdings)) return null
  const total = typeof p.totalUsd === 'number' ? p.totalUsd : 0
  const chains = new Set(p.holdings.map(h => h.chain).filter(Boolean))
  const chainNote = chains.size ? ` across ${chains.size} chain${chains.size === 1 ? '' : 's'}` : ''
  const priced = p.holdings
    .filter(h => h.symbol && typeof h.valueUsd === 'number' && (h.valueUsd ?? 0) > 0.005)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
  if (priced.length === 0) {
    return `Your portfolio is worth about $${total.toFixed(2)}${chainNote}. No priced holdings to list yet.`
  }
  const top = priced.slice(0, 6).map(h => `${h.symbol} ($${(h.valueUsd as number).toFixed(2)})`)
  const dust = p.holdings.filter(h => h.symbol && !(typeof h.valueUsd === 'number' && (h.valueUsd ?? 0) > 0.005)).length
  const dustNote = dust > 0 ? ` Plus ${dust} dust/unpriced position${dust === 1 ? '' : 's'}.` : ''
  return `Your portfolio is worth about $${total.toFixed(2)}${chainNote}. Top holdings: ${top.join(', ')}.${dustNote}`
}

function formatMoversFinal(result: unknown): string | null {
  const m = (result as { markets?: Array<{ symbol?: string; change24h?: number | null }> } | null)?.markets
  if (!Array.isArray(m)) return null
  const withCh = m.filter(x => x.symbol && typeof x.change24h === 'number') as Array<{ symbol: string; change24h: number }>
  if (!withCh.length) return null
  const fmt = (x: { symbol: string; change24h: number }) => `${x.symbol} ${x.change24h >= 0 ? '+' : ''}${x.change24h.toFixed(2)}%`
  const gain = [...withCh].sort((a, b) => b.change24h - a.change24h).slice(0, 3).map(fmt)
  const lose = [...withCh].sort((a, b) => a.change24h - b.change24h).slice(0, 3).map(fmt)
  return `Top gainers: ${gain.join(', ')}. Top losers: ${lose.join(', ')}.`
}

function formatTradeFinal(result: unknown): string | null {
  const t = result as { approved?: boolean; reason?: string; quote?: { symbol?: string; side?: string; fromAmount?: string; toAmount?: string; toAmountHuman?: string; toAmountUsd?: string | null } } | null
  if (!t || typeof t.approved !== 'boolean') return null
  const q = t.quote ?? {}
  const out = q.toAmountHuman ?? q.toAmount ?? ''
  const line = q.symbol ? `${q.side === 'sell' ? 'Sell' : 'Buy'} ${q.symbol}: ${q.fromAmount ?? ''} → ${out}${q.toAmountUsd ? ` (~$${q.toAmountUsd})` : ''}. ` : ''
  return `${line}${t.approved ? '✓ Within guardrail' : '✗ Blocked'} — ${t.reason ?? ''} You sign on-device; nothing is submitted automatically.`
}

function formatEnsFinal(result: unknown): string | null {
  const e = result as { name?: string | null; address?: string | null } | null
  if (!e) return null
  if (e.name && e.address) return `${e.name} ↔ ${e.address}`
  if (e.address) return `Resolves to ${e.address}`
  if (e.name) return `Reverse-resolves to ${e.name}`
  return null
}

function formatIdentityFinal(result: unknown): string | null {
  const i = result as { name?: string | null; network?: string | null } | null
  if (!i?.name) return null
  return `My on-chain identity is ${i.name}${i.network ? ` (${i.network})` : ''} — a real ENS name with published agent records.`
}

/** Reject tiny-model garbage (placeholder echoes, fabricated lists) in free-chat replies. */
function safeFinal(text: string): string {
  const t = text.trim()
  if (!t || /your answer here|answer here in plain words|tokenized stock [a-z]{1,3}\b/i.test(t)) {
    return 'I can help with your portfolio, the top movers, resolving an ENS name, or proposing a trade (e.g. "buy $100 of AAPLx"). What would you like?'
  }
  return t
}

type Routed = { tool: string; args: Record<string, unknown>; format: (r: unknown) => string | null }

/** Map a user message straight to a tool + deterministic formatter. The 1B model is
 * unreliable at emitting tool-call JSON, so for the common asks we skip it entirely:
 * call the real tool and render from real data. Open-ended questions fall to the LLM. */
function routeIntent(question: string): Routed | null {
  const s = question.toLowerCase()
  if (/\b(portfolio|holdings?|net worth|what do i (own|hold)|my (stocks|assets|positions|balance)|how much.*(worth|have))\b/.test(s))
    return { tool: 'get_portfolio', args: {}, format: formatPortfolioFinal }
  if (/\b(movers?|gainers?|losers?|moving|what'?s up|what'?s down|biggest (gainer|loser)|top (stocks?|performers?))\b/.test(s))
    return { tool: 'list_markets', args: {}, format: formatMoversFinal }
  if (/\b(buy|purchase|sell|propose|trade)\b/.test(s)) {
    const side: 'buy' | 'sell' = /\bsell\b/.test(s) ? 'sell' : 'buy'
    const amt = /\$?\s*(\d+(?:\.\d+)?)/.exec(question)?.[1]
    const sym = /\b([A-Za-z]{1,6}x)\b/.exec(question)?.[1] ?? /\b([A-Z]{2,6})\b/.exec(question)?.[1]
    if (amt && sym) return { tool: 'propose_trade', args: { symbol: sym, side, amount: amt }, format: formatTradeFinal }
  }
  const ens = /([a-z0-9-]+\.eth)\b/i.exec(question)?.[1] ?? /\b(0x[a-fA-F0-9]{40})\b/.exec(question)?.[1]
  if (ens || /\bresolve\b/.test(s)) {
    const query = ens ?? /\bresolve\s+(\S+)/i.exec(question)?.[1] ?? ''
    if (query) return { tool: 'resolve_ens', args: { query }, format: formatEnsFinal }
  }
  if (/\b(your (identity|ens|name)|agent identity|who are you)\b/.test(s))
    return { tool: 'agent_identity', args: {}, format: formatIdentityFinal }
  return null
}

export function useLocalLlm(userId: string | undefined) {
  const [status, setStatus] = useState<LlmStatus>('idle')
  const [progress, setProgress] = useState(0)
  const [progressText, setProgressText] = useState('')
  const engineRef = useRef<MLCEngine | null>(null)
  const toolsRef = useRef<AgentToolSpec[]>([])

  const load = useCallback(async () => {
    if (engineRef.current) { setStatus('ready'); return }
    if (!webgpuAvailable()) { setStatus('unsupported'); return }
    setStatus('loading')
    try {
      const [{ CreateMLCEngine }, toolData] = await Promise.all([
        import('@mlc-ai/web-llm'),
        getAgentTools(),
      ])
      toolsRef.current = toolData.tools
      engineRef.current = await CreateMLCEngine(MODEL_ID, {
        initProgressCallback: (r: InitProgressReport) => {
          setProgress(r.progress ?? 0)
          setProgressText(r.text ?? '')
        },
      })
      setStatus('ready')
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Failed to load model')
      setStatus('error')
    }
  }, [])

  const ask = useCallback(
    async (question: string, onEvent: (e: AgentEvent) => void): Promise<void> => {
      if (!userId) { onEvent({ kind: 'error', text: 'Sign in first' }); return }

      // Deterministic path: for the common asks, call the tool directly and render
      // from real data — never let the tiny model fabricate numbers or echo prompts.
      // Works even while the model is still downloading.
      const routed = routeIntent(question)
      if (routed) {
        setStatus('thinking')
        onEvent({ kind: 'tool', text: routed.tool, data: routed.args })
        try {
          const result = await invokeAgentTool(routed.tool, userId, routed.args)
          onEvent({ kind: 'tool-result', text: routed.tool, data: result })
          // A trade proposal gets an interactive approve/reject card, not just text —
          // approval is where the user signs on-device (the self-custodial boundary).
          if (routed.tool === 'propose_trade' && (result as TradeProposal)?.quote) {
            const summary = routed.format(result)
            onEvent({ kind: 'proposal', text: summary ?? 'Trade proposal', data: result })
          } else {
            const summary = routed.format(result)
            onEvent({ kind: 'final', text: summary ?? JSON.stringify(result).slice(0, 500) })
          }
        } catch (err) {
          onEvent({ kind: 'final', text: `That didn't work: ${err instanceof Error ? err.message : 'tool failed'}` })
        } finally {
          setStatus('ready')
        }
        return
      }

      const engine = engineRef.current
      if (!engine) { onEvent({ kind: 'error', text: 'Model is still loading — try again in a moment, or ask about your portfolio or top movers.' }); return }
      setStatus('thinking')
      const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
        { role: 'system', content: buildSystemPrompt(toolsRef.current) },
        { role: 'user', content: question },
      ]
      try {
        for (let step = 0; step < 6; step++) {
          const reply = await engine.chat.completions.create({
            messages,
            temperature: 0.2,
            max_tokens: 512,
          })
          const content = reply.choices[0]?.message?.content ?? ''
          messages.push({ role: 'assistant', content })
          const parsed = parseAgentReply(content)
          if (!parsed) {
            onEvent({ kind: 'final', text: safeFinal(content) })
            break
          }
          if (parsed.action === 'final') {
            onEvent({ kind: 'final', text: safeFinal(parsed.message ?? '') })
            break
          }
          if (parsed.action === 'call' && parsed.tool) {
            onEvent({ kind: 'tool', text: parsed.tool, data: parsed.args })
            try {
              const result = await invokeAgentTool(parsed.tool, userId, parsed.args ?? {})
              onEvent({ kind: 'tool-result', text: parsed.tool, data: result })
              // Portfolio: answer deterministically from the data (the tiny model
              // otherwise invents numbers / echoes placeholders), and stop.
              if (parsed.tool === 'get_portfolio') {
                const summary = formatPortfolioFinal(result)
                if (summary) { onEvent({ kind: 'final', text: summary }); return }
              }
              messages.push({ role: 'user', content: `Observation from ${parsed.tool}: ${JSON.stringify(result).slice(0, 2500)}` })
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'tool failed'
              onEvent({ kind: 'tool-result', text: `${parsed.tool} (error)`, data: msg })
              messages.push({ role: 'user', content: `Tool ${parsed.tool} failed: ${msg}` })
            }
            continue
          }
          onEvent({ kind: 'final', text: safeFinal(content) })
          break
        }
      } catch (err) {
        onEvent({ kind: 'error', text: err instanceof Error ? err.message : 'Agent error' })
      } finally {
        setStatus('ready')
      }
    },
    [userId],
  )

  return { status, progress, progressText, load, ask }
}
