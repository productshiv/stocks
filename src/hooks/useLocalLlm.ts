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
  kind: 'thought' | 'tool' | 'tool-result' | 'final' | 'error'
  text: string
  data?: unknown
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
      const engine = engineRef.current
      if (!engine) { onEvent({ kind: 'error', text: 'Model not loaded' }); return }
      if (!userId) { onEvent({ kind: 'error', text: 'Sign in first' }); return }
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
            onEvent({ kind: 'final', text: content.trim() || 'No response.' })
            break
          }
          if (parsed.action === 'final') {
            onEvent({ kind: 'final', text: parsed.message ?? 'Done.' })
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
          onEvent({ kind: 'final', text: content.trim() })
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
