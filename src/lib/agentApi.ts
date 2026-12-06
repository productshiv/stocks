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

/** The signed-in user's identity for user-scoped agent calls. The Google access token
 * is sent when available (preferred, verified server-side) but is short-lived; userId
 * is the durable fallback, consistent with the rest of the app's user-scoped endpoints. */
export interface AgentAuth { userId: string; email?: string | null; accessToken?: string | null }

function authBody(auth: AgentAuth): Record<string, unknown> {
  return { userId: auth.userId, email: auth.email ?? undefined, accessToken: auth.accessToken ?? undefined }
}

/** Mint the agent token for the signed-in user. */
export async function mintAgentToken(auth: AgentAuth): Promise<{ token: string; mcpPath: string }> {
  const res = await fetch('/api/agent/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(authBody(auth)),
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

export interface SubnameSkill { id: string; label: string; description: string }

export interface SubnameConfig {
  configured: boolean
  parent: string | null
  network: 'sepolia' | 'mainnet'
  skills: SubnameSkill[]
}

export async function getSubnameConfig(): Promise<SubnameConfig> {
  const res = await fetch('/api/agent/subname/config')
  return readJsonResponse(res, '/api/agent/subname/config')
}

export interface SubAgent {
  name: string
  parent: string
  network: 'sepolia' | 'mainnet'
  address: string | null
  records: Record<string, string>
  skills: string[]
  maxTradeUsd: number
}

/** Register a skill-scoped sub-agent under the platform namespace (gasless). */
export async function registerSubAgent(
  auth: AgentAuth,
  input: { label: string; skills: string[]; maxTradeUsd?: number; address?: string },
): Promise<SubAgent> {
  const res = await fetch('/api/agent/subname', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...authBody(auth), ...input }),
  })
  const body = await readJsonResponse<{ ok: boolean; error?: string } & SubAgent>(res, '/api/agent/subname')
  if (!body.ok) throw new Error(body.error ?? 'registration failed')
  return body
}

/** The signed-in user's existing sub-agent, if they've registered one. */
export async function getMySubAgent(auth: AgentAuth): Promise<(SubAgent & { label: string }) | null> {
  const res = await fetch('/api/agent/subname/me', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(authBody(auth)),
  })
  const body = await readJsonResponse<{ profile: (SubAgent & { label: string }) | null }>(res, '/api/agent/subname/me')
  return body.profile ?? null
}

export interface HederaWallet {
  accountId: string
  evmAddress: string
  hashscan: string
  balance: string | null
}

export async function getHederaConfig(): Promise<{ operatorConfigured: boolean; network: string }> {
  const res = await fetch('/api/agent/hedera/config')
  return readJsonResponse(res, '/api/agent/hedera/config')
}

export interface AuditTopic { configured: boolean; network: string; topicId: string | null; hashscan: string | null }

/** The shared Hedera HCS topic every agent action is notarized to. */
export async function getAuditTopic(): Promise<AuditTopic> {
  const res = await fetch('/api/agent/hedera/audit')
  return readJsonResponse(res, '/api/agent/hedera/audit')
}

export interface AuditMessage {
  sequenceNumber: number
  consensusTimestamp: string
  payload: { kind?: string; action?: string; tool?: string; subject?: string; source?: string; ok?: boolean; ts?: number } | null
  hashscan: string
}

/** The agent audit log read back from the Hedera mirror node (most recent first). */
export async function getAuditMessages(): Promise<{ topicId: string | null; hashscan: string | null; messages: AuditMessage[] }> {
  const res = await fetch('/api/agent/hedera/audit/messages')
  return readJsonResponse(res, '/api/agent/hedera/audit/messages')
}

/** Create (once) or fetch the signed-in user's Hedera testnet wallet. */
export async function getHederaWallet(auth: AgentAuth): Promise<HederaWallet> {
  const res = await fetch('/api/agent/hedera/wallet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(authBody(auth)),
  })
  return readJsonResponse(res, '/api/agent/hedera/wallet')
}

/** Fetch just the balance for an account — loaded separately so a slow mirror-node
 * response never holds up showing the wallet card. */
export async function getHederaBalance(accountId: string): Promise<string | null> {
  const res = await fetch(`/api/agent/hedera/balance?accountId=${encodeURIComponent(accountId)}`)
  const body = await readJsonResponse<{ balance: string | null }>(res, '/api/agent/hedera/balance')
  return body.balance
}
