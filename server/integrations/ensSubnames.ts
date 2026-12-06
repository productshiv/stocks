// Gasless ENS subname issuance — "agent fleet as a subtree of your namespace".
//
// The platform owns a parent ENS name (ENS_PARENT_NAME, e.g. cropsfire.eth). Each
// user can register a skill-scoped sub-agent under it (alex.cropsfire.eth). Subnames
// are issued OFFCHAIN via Namespace (CCIP-Read / ENSIP-10 wildcard resolution), so
// issuance is gasless for both the platform and the user — the only on-chain step is
// a one-time setResolver on the parent, done once in the Namespace dev portal.
//
// Resolution is standard: the Namespace hybrid resolver answers through the ENS
// UniversalResolver, so our existing viem getEnsText/getEnsAddress (see ens.ts)
// resolve these subnames with no special client.
import { AGENT_SKILLS, skillLabel } from '../agent/skills.js'

export function subnameNetwork(): 'sepolia' | 'mainnet' {
  const raw = (process.env.ENS_SUBNAME_NETWORK ?? process.env.ENS_NETWORK ?? 'sepolia').toLowerCase()
  return raw === 'mainnet' ? 'mainnet' : 'sepolia'
}

export function parentName(): string | null {
  return process.env.ENS_PARENT_NAME?.trim() || null
}

function apiKey(): string | null {
  return process.env.NAMESPACE_API_KEY?.trim() || null
}

/** Subname issuance is only available when the parent name + Namespace key are set. */
export function subnamesConfigured(): boolean {
  return Boolean(apiKey() && parentName())
}

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/

/** A DNS-safe ENS label: lowercase alphanumeric + internal hyphens, 2–63 chars. */
export function normalizeLabel(input: string): string | null {
  const label = (input ?? '').trim().toLowerCase()
  return LABEL_RE.test(label) ? label : null
}

const MCP_KEY = 'agent-endpoint[mcp]'

/** Build the ENS text records that publish this sub-agent's identity (ENSIP-26). */
export function buildRecords(opts: {
  label: string
  skills: string[]
  maxTradeUsd: number
  mcpEndpoint?: string | null
}): Record<string, string> {
  const skillLabels = opts.skills.map(skillLabel)
  const records: Record<string, string> = {
    description: `${opts.label} — a self-custodial Cropsfi trading sub-agent${
      skillLabels.length ? ` (${skillLabels.join(', ')})` : ''
    }.`,
    'agent-context': JSON.stringify({
      platform: 'Cropsfi',
      kind: 'trading-sub-agent',
      selfCustodial: true,
      skills: opts.skills,
      maxTradeUsd: opts.maxTradeUsd,
      note: 'Proposes trades within a per-trade USD guardrail; the user signs on-device.',
    }),
  }
  if (opts.mcpEndpoint) records[MCP_KEY] = opts.mcpEndpoint
  return records
}

export interface IssuedSubname {
  name: string
  parent: string
  network: 'sepolia' | 'mainnet'
  address: string | null
  records: Record<string, string>
}

interface IssueInput {
  label: string
  skills: string[]
  maxTradeUsd: number
  address?: string | null
  mcpEndpoint?: string | null
  owner?: string | null
  /** Override the generated records (used for the platform agent's own subname). */
  texts?: Record<string, string> | null
  /** If the subname already exists, update its records instead of erroring. */
  upsert?: boolean
}

/**
 * Issue a gasless subname under the platform parent and set its agent records.
 * Dynamically imports the Namespace SDK so a missing/unconfigured install degrades
 * to a clear error instead of crashing the server at boot.
 */
export async function issueSubname(input: IssueInput): Promise<IssuedSubname> {
  const parent = parentName()
  const key = apiKey()
  if (!parent || !key) {
    throw new Error('Subname issuance is not configured (set ENS_PARENT_NAME and NAMESPACE_API_KEY).')
  }
  const label = normalizeLabel(input.label)
  if (!label) {
    throw new Error('Invalid label — use 2–63 lowercase letters, numbers or hyphens.')
  }

  const mod = await import('@namespacesdk/offchain-manager').catch(() => null)
  if (!mod) {
    throw new Error('Namespace SDK unavailable — run `npm install @namespacesdk/offchain-manager`.')
  }
  const network = subnameNetwork()
  const { createOffchainClient, ChainName } = mod
  const client = createOffchainClient({ mode: network })
  client.setApiKey(parent, key)

  const fullName = `${label}.${parent}`
  // Source of truth for create-vs-update: does the offchain record actually exist?
  // (isSubnameAvailable can say "taken" for a name that has no offchain record yet,
  // which made updateSubname 404.)
  const existing = await client.getSingleSubname(fullName).catch(() => null)
  if (existing && !input.upsert) {
    throw new Error(`${fullName} is already taken — choose another label.`)
  }

  const records = input.texts ?? buildRecords({
    label,
    skills: input.skills,
    maxTradeUsd: input.maxTradeUsd,
    mcpEndpoint: input.mcpEndpoint,
  })
  const texts = Object.entries(records).map(([k, v]) => ({ key: k, value: v }))
  const addresses = input.address ? [{ chain: ChainName.Ethereum, value: input.address }] : []

  if (existing) {
    // Already in the offchain store — update records so they resolve.
    await client.updateSubname(fullName, { texts, addresses })
  } else {
    await client.createSubname({
      parentName: parent,
      label,
      owner: input.owner ?? input.address ?? undefined,
      texts,
      addresses,
    })
  }

  return { name: fullName, parent, network, address: input.address ?? null, records }
}

/** Records that publish the platform agent's own identity (ENSIP-26). */
function platformAgentRecords(mcpEndpoint?: string | null): Record<string, string> {
  const records: Record<string, string> = {
    description: 'Cropsfi — a self-custodial tokenized-stock trading agent. Issues skill-scoped sub-agents under this namespace.',
    'agent-context': JSON.stringify({
      platform: 'Cropsfi',
      kind: 'platform-trading-agent',
      selfCustodial: true,
      note: 'Proposes trades within a per-trade USD guardrail; the user signs on-device.',
    }),
  }
  if (mcpEndpoint) records[MCP_KEY] = mcpEndpoint
  return records
}

/**
 * Give the platform agent its own ENS identity without any manual step: if
 * AGENT_ENS_NAME isn't set and subnames are configured, issue `<AGENT_ENS_LABEL>.<parent>`
 * (default label "agent") gaslessly and point AGENT_ENS_NAME at it for this process.
 * Idempotent — a name already issued on a prior boot is simply adopted.
 */
export async function ensureAgentSubname(mcpEndpoint?: string | null): Promise<string | null> {
  const explicit = process.env.AGENT_ENS_NAME?.trim() || null
  const parent = parentName()

  // Without issuance configured, we can only honor a name set by hand (resolution only).
  if (!subnamesConfigured() || !parent) return explicit

  // Figure out which subname to issue. An explicit AGENT_ENS_NAME under our parent is
  // issued too (so its records actually exist and resolve); an explicit name OUTSIDE
  // our namespace we can't issue, so just honor it as-is.
  let label: string | null
  let fullName: string
  if (explicit) {
    if (!explicit.endsWith(`.${parent}`)) return explicit
    label = normalizeLabel(explicit.slice(0, explicit.length - parent.length - 1))
    fullName = explicit
  } else {
    label = normalizeLabel(process.env.AGENT_ENS_LABEL?.trim() || 'agent')
    fullName = label ? `${label}.${parent}` : ''
  }
  if (!label) return explicit

  try {
    await issueSubname({ label, skills: [], maxTradeUsd: 0, mcpEndpoint, texts: platformAgentRecords(mcpEndpoint), upsert: true })
    process.env.AGENT_ENS_NAME = fullName
    console.log(`[ens] platform agent identity ready: ${fullName}`)
    return fullName
  } catch (err) {
    console.warn(`[ens] could not issue agent subname ${fullName}:`, err instanceof Error ? err.message : err)
    return explicit ?? fullName
  }
}

/** Public-facing config so the UI can show the parent and whether registration is on. */
export function subnameConfig(): {
  configured: boolean
  parent: string | null
  network: 'sepolia' | 'mainnet'
  skills: typeof AGENT_SKILLS
} {
  return { configured: subnamesConfigured(), parent: parentName(), network: subnameNetwork(), skills: AGENT_SKILLS }
}
