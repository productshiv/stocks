// In-browser local LLM agent (WebLLM / WebGPU). The model runs entirely in the
// browser — no prompt, portfolio, or key ever leaves the device. It drives the
// Cropsfire agent tools through a strict JSON tool-calling loop against /api/agent/*.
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
    'You are the Cropsfire trading agent. You help the user understand the market and manage their tokenized-stock portfolio.',
    'You can call tools. To call a tool, reply with ONLY a JSON object on a single line:',
    '{"action":"call","tool":"<name>","args":{...}}',
    'When you have enough information to answer, reply with ONLY:',
    '{"action":"final","message":"<your answer in plain language>"}',
    'Never trade without using propose_trade (it enforces spending guardrails and the user signs on-device).',
    'Available tools:',
    ...lines,
    'Rules: output strictly one JSON object, no prose outside JSON, no markdown fences.',
  ].join('\n')
}

function extractJson(text: string): { action?: string; tool?: string; args?: Record<string, unknown>; message?: string } | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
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
          const parsed = extractJson(content)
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
