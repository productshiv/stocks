// Client for the agentic backend (/api/agent/*). Used by the in-browser local LLM
// and the Agent dock UI.
import { readJsonResponse } from './api'

export interface AgentToolSpec {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export async function getAgentTools(): Promise<{ tools: AgentToolSpec[]; guardrail: { maxTradeUsd: number } }> {
  const res = await fetch('/api/agent/tools')
  return readJsonResponse(res, '/api/agent/tools')
}

export async function invokeAgentTool(tool: string, userId: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const res = await fetch('/api/agent/invoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool, userId, args }),
  })
  const body = await readJsonResponse<{ ok: boolean; result?: unknown; error?: string }>(res, '/api/agent/invoke')
  if (!body.ok) throw new Error(body.error ?? 'tool failed')
  return body.result
}

/** Mint the agent token. Identity is verified server-side from the Google access token. */
export async function mintAgentToken(accessToken: string): Promise<{ token: string; mcpPath: string }> {
  const res = await fetch('/api/agent/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken }),
  })
  return readJsonResponse(res, '/api/agent/token')
}

export interface AgentIdentity {
  name: string | null
  network: 'sepolia' | 'mainnet'
  address: string | null
  records: Record<string, string>
  resolves: boolean
  registration?: {
    configured: boolean
    agentId: string | null
    recordKey: string | null
    recordSet: boolean
    onchain: { owner: string | null; uri: string | null } | null
    verified: boolean
  }
}

export async function getAgentIdentity(): Promise<AgentIdentity> {
  const res = await fetch('/api/agent/identity')
  return readJsonResponse(res, '/api/agent/identity')
}
