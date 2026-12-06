// Hedera integration — "Smartest DeFi Agent".
//
// The agent runs a decide -> act -> audit loop on Hedera testnet:
//   1. DECIDE: read a market signal and choose an action (threshold/LLM driven).
//   2. ACT:    execute a real DeFi action (SaucerSwap v2 swap) via the Hedera
//              JSON-RPC relay (EVM, chainId 296) using viem.
//   3. AUDIT:  publish the decision + result to a Hedera Consensus Service (HCS)
//              topic — an immutable, verifiable decision trail (track bonus).
//
// Tatum does not cover Hedera, so this is the one integration that intentionally
// goes outside Tatum. Everything is env-configured and degrades gracefully: with
// no Hedera creds set, the tools return a clear "not configured" status instead of
// throwing, so the rest of the app is unaffected.
import {
  createPublicClient,
  createWalletClient,
  http,
  encodeFunctionData,
  parseEther,
  type Address,
  type Chain,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { getOrCreateHcsTopic } from './hederaWallet.js'
import { skillLabel } from '../agent/skills.js'

/** Hedera testnet as an EVM chain (JSON-RPC relay). */
const HEDERA_TESTNET: Chain = {
  id: 296,
  name: 'Hedera Testnet',
  nativeCurrency: { name: 'HBAR', symbol: 'HBAR', decimals: 18 },
  rpcUrls: { default: { http: ['https://testnet.hashio.io/api'] } },
  blockExplorers: { default: { name: 'HashScan', url: 'https://hashscan.io/testnet' } },
}

function evmRpc(): string {
  return process.env.HEDERA_JSON_RPC?.trim() || HEDERA_TESTNET.rpcUrls.default.http[0]
}

export function hederaConfigured(): boolean {
  return Boolean(process.env.HEDERA_EVM_PK)
}

/**
 * Per-user execution context. When provided, the agent acts on the USER's Hedera
 * account (their key for the relay swap + HTS association + HCS submit) instead of
 * the shared env operator. `privateKey` is a raw ECDSA hex key.
 */
export interface HederaAgentContext {
  accountId: string
  evmAddress: string
  privateKey: string
}

/**
 * Convert a Hedera entity id ("0.0.N") to its EVM long-zero address. Passes a 0x
 * address through unchanged. Lets operators configure friendly Hedera IDs while
 * viem talks to the JSON-RPC relay in EVM address form.
 */
function toEvmAddress(idOrAddr: string): Address | null {
  const v = idOrAddr.trim()
  if (/^0x[a-fA-F0-9]{40}$/.test(v)) return v as Address
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)$/)
  if (!m) return null
  const num = BigInt(m[3])
  return (`0x${num.toString(16).padStart(40, '0')}`) as Address
}

/** SaucerSwap V1 router (UniswapV2-style). Testnet default: 0.0.19264. */
function routerAddress(): Address | null {
  const r = process.env.HEDERA_DEX_ROUTER_ID?.trim() || process.env.HEDERA_DEX_ROUTER?.trim()
  return r ? toEvmAddress(r) : null
}

// Parse the env operator key with the correct type. Raw hex is ambiguous and the
// SDK's generic parser guesses ED25519 → INVALID_SIGNATURE on an ECDSA account, so
// default raw hex to ECDSA (portal.hedera.com + our wallets). HEDERA_KEY_TYPE overrides.
type SdkPrivateKey = typeof import('@hashgraph/sdk')['PrivateKey']
function parseEnvOperatorKey(PrivateKey: SdkPrivateKey, raw: string) {
  const hint = (process.env.HEDERA_KEY_TYPE ?? '').toLowerCase()
  const hex = raw.replace(/^0x/, '')
  if (hint === 'ed25519') return PrivateKey.fromStringED25519(raw)
  if (hint === 'ecdsa') return PrivateKey.fromStringECDSA(raw)
  if (hex.length > 64 && /^30[0-9a-fA-F]+$/.test(hex)) {
    try { return PrivateKey.fromStringDer(raw) } catch { return PrivateKey.fromStringECDSA(raw) }
  }
  try { return PrivateKey.fromStringECDSA(raw) } catch { return PrivateKey.fromString(raw) }
}

/** Associate the HTS output token to the operator account (required before it can
 * receive the token). Idempotent — a already-associated error is treated as success. */
async function associateOutputToken(tokenId: string, ctx?: HederaAgentContext): Promise<string | null> {
  const accountId = ctx?.accountId ?? process.env.HEDERA_ACCOUNT_ID?.trim()
  const envKey = process.env.HEDERA_PRIVATE_KEY?.trim()
  if (!accountId || (!ctx && !envKey)) return 'Set HEDERA_ACCOUNT_ID/HEDERA_PRIVATE_KEY to auto-associate the output token.'
  try {
    const { Client, TokenAssociateTransaction, PrivateKey } = await import('@hashgraph/sdk')
    const operatorKey = ctx ? PrivateKey.fromStringECDSA(ctx.privateKey) : parseEnvOperatorKey(PrivateKey, envKey!)
    const client = Client.forTestnet().setOperator(accountId, operatorKey)
    try {
      await (await new TokenAssociateTransaction()
        .setAccountId(accountId)
        .setTokenIds([tokenId])
        .execute(client)).getReceipt(client)
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (!/TOKEN_ALREADY_ASSOCIATED/i.test(msg)) { client.close(); return msg || 'associate failed' }
    }
    client.close()
    return null
  } catch (err) {
    return err instanceof Error ? err.message : 'associate failed'
  }
}

const SWAP_ETH_FOR_TOKENS_ABI = [
  {
    type: 'function',
    name: 'swapExactETHForTokens',
    stateMutability: 'payable',
    inputs: [
      { name: 'amountOutMin', type: 'uint256' },
      { name: 'path', type: 'address[]' },
      { name: 'to', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amounts', type: 'uint256[]' }],
  },
] as const

const GET_AMOUNTS_OUT_ABI = [
  {
    type: 'function',
    name: 'getAmountsOut',
    stateMutability: 'view',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'path', type: 'address[]' },
    ],
    outputs: [{ name: 'amounts', type: 'uint256[]' }],
  },
] as const

export type AgentDecision = 'BUY' | 'HOLD'

export interface HederaSignal {
  symbol: string
  price: number | null
  change24h: number | null
}

/** One skill's transparent contribution to the decision (for the audit trail). */
export interface SkillContribution {
  id: string
  label: string
  score: number // -1..1, the skill's directional read of the signal
  weight: number // relative weight
  contribution: number // score * weight
}

export interface HederaDecisionResult {
  configured: boolean
  decision: AgentDecision
  reason: string
  signal: HederaSignal
  skills: string[]
  weights?: Record<string, number> | null
  score: number // weighted net score that drove the decision
  breakdown: SkillContribution[]
  guarded: boolean
  swap?: {
    executed: boolean
    proposed?: boolean
    note?: string
    txHash?: string
    hashscan?: string
    amountInHbar?: string
    associateNote?: string | null
    error?: string
  }
  audit?: {
    topicId?: string
    sequenceNumber?: string
    hashscan?: string
    error?: string
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const round2 = (v: number) => Math.round(v * 100) / 100

// How each skill reads the live signal (−1 bearish … +1 bullish). Deliberately
// simple and legible — the point is the decision is explainable, not a black box.
function skillScore(id: string, signal: HederaSignal): number {
  const ch = signal.change24h ?? 0
  switch (id) {
    case 'momentum':  return ch > 8 ? -0.5 : clamp(ch / 5, -1, 1)   // ride winners, trim overheated
    case 'news':      return clamp(ch / 8, -1, 1) * 0.6             // weigh recent price action
    case 'dca':       return 0.3                                     // steady accumulation bias
    case 'rebalance': return clamp(-ch / 10, -0.5, 0.5)             // lean into dips, trim rips
    default:          return 0
  }
}

const DECISION_THRESHOLD = 0.15

/**
 * Skill-weighted, explainable decision. Each selected skill scores the signal; the
 * weighted net score drives BUY/HOLD, and the full breakdown is returned so the whole
 * rationale (skills, weights, per-skill contributions) can be notarized on HCS.
 * "Guarded" is a risk gate: the agent proposes but never auto-executes.
 */
export function decideWithSkills(
  signal: HederaSignal,
  skills: string[],
  weights?: Record<string, number> | null,
): { decision: AgentDecision; reason: string; score: number; breakdown: SkillContribution[]; guarded: boolean } {
  const active = skills.length ? skills : ['momentum']
  const guarded = active.includes('guarded')
  const breakdown: SkillContribution[] = active
    .filter(id => id !== 'guarded')
    .map(id => {
      const weight = Math.max(0, weights?.[id] ?? 1)
      const score = round2(skillScore(id, signal))
      return { id, label: skillLabel(id), score, weight, contribution: round2(score * weight) }
    })
  const totalW = breakdown.reduce((s, r) => s + r.weight, 0) || 1
  const score = round2(breakdown.reduce((s, r) => s + r.contribution, 0) / totalW)
  const decision: AgentDecision = signal.change24h == null ? 'HOLD' : score > DECISION_THRESHOLD ? 'BUY' : 'HOLD'
  const parts = breakdown.map(r => `${r.label} ${r.contribution >= 0 ? '+' : ''}${r.contribution}`).join(', ')
  const base = signal.change24h == null
    ? 'No live signal available; holding.'
    : `${decision} on weighted score ${score >= 0 ? '+' : ''}${score} (${parts || 'no directional skills'}).`
  const reason = guarded && decision === 'BUY' ? `${base} Guarded: proposing only — you sign on-device.` : base
  return { decision, reason, score, breakdown, guarded }
}

/** Back-compat momentum-only decision. */
export function decide(signal: HederaSignal): { decision: AgentDecision; reason: string } {
  const { decision, reason } = decideWithSkills(signal, ['momentum'])
  return { decision, reason }
}

/** Execute the DeFi action: a small SaucerSwap v2 swap on Hedera testnet. */
async function executeSwap(ctx?: HederaAgentContext): Promise<NonNullable<HederaDecisionResult['swap']>> {
  const pk = ctx?.privateKey ?? process.env.HEDERA_EVM_PK?.trim()
  const router = routerAddress()
  const whbarId = process.env.HEDERA_WHBAR_ID?.trim()
  const tokenId = process.env.HEDERA_SWAP_TOKEN_ID?.trim()
  const amountHbar = process.env.HEDERA_SWAP_HBAR?.trim() || '0.01'
  if (!pk || !router || !whbarId || !tokenId) {
    return { executed: false, error: 'Set HEDERA_DEX_ROUTER_ID, HEDERA_WHBAR_ID and HEDERA_SWAP_TOKEN_ID (and a user wallet or HEDERA_EVM_PK) to execute swaps.' }
  }
  const whbar = toEvmAddress(whbarId)
  const outToken = toEvmAddress(tokenId)
  if (!whbar || !outToken) {
    return { executed: false, error: 'HEDERA_WHBAR_ID / HEDERA_SWAP_TOKEN_ID must be 0.0.x ids or 0x addresses.' }
  }
  const path = [whbar, outToken]
  // HTS: the account must be associated with the output token before it can receive it.
  const assocError = await associateOutputToken(tokenId, ctx)
  const account = privateKeyToAccount(pk.startsWith('0x') ? (pk as `0x${string}`) : `0x${pk}`)
  const transport = http(evmRpc())
  const pub = createPublicClient({ chain: HEDERA_TESTNET, transport })
  const wallet = createWalletClient({ account, chain: HEDERA_TESTNET, transport })
  const amountIn = parseEther(amountHbar)

  try {
    let amountOutMin = 0n
    try {
      const { result } = await pub.simulateContract({
        address: router,
        abi: GET_AMOUNTS_OUT_ABI,
        functionName: 'getAmountsOut',
        args: [amountIn, path],
      })
      const amounts = result as bigint[]
      const out = amounts[amounts.length - 1] ?? 0n
      amountOutMin = (out * 95n) / 100n // 5% slippage
    } catch { /* quote optional; proceed with 0 min for testnet demo */ }

    const data = encodeFunctionData({
      abi: SWAP_ETH_FOR_TOKENS_ABI,
      functionName: 'swapExactETHForTokens',
      args: [amountOutMin, path, account.address, BigInt(Math.floor(Date.now() / 1000) + 1200)],
    })
    const hash = await wallet.sendTransaction({ to: router, data, value: amountIn })
    return {
      executed: true,
      txHash: hash,
      hashscan: `https://hashscan.io/testnet/transaction/${hash}`,
      amountInHbar: amountHbar,
      associateNote: assocError,
    }
  } catch (err) {
    return { executed: false, amountInHbar: amountHbar, associateNote: assocError, error: err instanceof Error ? err.message : 'swap failed' }
  }
}

/** A single agent action, notarized to the shared HCS audit topic. */
export interface AgentActionAudit {
  action: string // e.g. 'tool.invoke'
  tool?: string
  subject?: string // the acting user id or sub-agent name
  source?: string // 'local-llm' | 'mcp' | 'ui'
  ok?: boolean
  summary?: string
}

/** Notarize any agent action to the shared HCS audit topic (platform-funded,
 * best-effort). Returns the topic + sequence number, or an error field. Safe to
 * call fire-and-forget — it never throws. */
export async function auditAgentAction(entry: AgentActionAudit): Promise<NonNullable<HederaDecisionResult['audit']>> {
  try {
    return await auditToHcs({ kind: 'agent-action', ...entry, ts: Date.now() })
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'audit failed' }
  }
}

/** The shared audit topic (auto-created on first use), for the UI to link to. */
export async function auditTopic(): Promise<{ topicId: string | null; hashscan: string | null }> {
  const topicId = await getOrCreateHcsTopic().catch(() => null)
  return { topicId, hashscan: topicId ? `https://hashscan.io/testnet/topic/${topicId}` : null }
}

/** Publish the decision to an HCS topic for a verifiable audit trail. */
async function auditToHcs(payload: unknown, ctx?: HederaAgentContext): Promise<NonNullable<HederaDecisionResult['audit']>> {
  const accountId = ctx?.accountId ?? process.env.HEDERA_ACCOUNT_ID?.trim()
  const envKey = process.env.HEDERA_PRIVATE_KEY?.trim()
  // Topic is auto-created with the operator account if HEDERA_HCS_TOPIC is unset.
  const topicId = await getOrCreateHcsTopic()
  if (!accountId || (!ctx && !envKey) || !topicId) {
    return { error: 'Set HEDERA_ACCOUNT_ID/HEDERA_PRIVATE_KEY (operator) — the audit topic is then created automatically.' }
  }
  try {
    const { Client, TopicMessageSubmitTransaction, PrivateKey } = await import('@hashgraph/sdk')
    const operatorKey = ctx ? PrivateKey.fromStringECDSA(ctx.privateKey) : parseEnvOperatorKey(PrivateKey, envKey!)
    const client = Client.forTestnet().setOperator(accountId, operatorKey)
    const submit = await new TopicMessageSubmitTransaction({
      topicId,
      message: JSON.stringify(payload),
    }).execute(client)
    const receipt = await submit.getReceipt(client)
    client.close()
    return {
      topicId,
      sequenceNumber: receipt.topicSequenceNumber?.toString(),
      hashscan: `https://hashscan.io/testnet/topic/${topicId}`,
    }
  } catch (err) {
    return { topicId, error: err instanceof Error ? err.message : 'HCS submit failed' }
  }
}

// Cooldown so an authenticated agent can't drain the server's funded Hedera key by
// repeatedly triggering swaps. One real swap per window (default 30s).
let lastSwapAt = 0
function swapCooldownMs(): number {
  const v = Number(process.env.HEDERA_SWAP_COOLDOWN_MS ?? 30_000)
  return Number.isFinite(v) && v >= 0 ? v : 30_000
}

export interface RunAgentOptions {
  ctx?: HederaAgentContext
  skills?: string[]
  weights?: Record<string, number> | null
}

/** Full decide -> act -> audit loop. The decision is skill-weighted and the whole
 * rationale is notarized to HCS. With `ctx`, it runs on the user's account. */
export async function runHederaDefiAgent(signal: HederaSignal, opts: RunAgentOptions = {}): Promise<HederaDecisionResult> {
  const { ctx, skills = [], weights = null } = opts
  const { decision, reason, score, breakdown, guarded } = decideWithSkills(signal, skills, weights)
  const result: HederaDecisionResult = {
    configured: Boolean(ctx) || hederaConfigured(),
    decision,
    reason,
    signal,
    skills: skills.length ? skills : ['momentum'],
    weights,
    score,
    breakdown,
    guarded,
  }
  if (decision === 'BUY') {
    if (guarded) {
      // Guarded skill: the agent proposes but never auto-executes — user signs on-device.
      result.swap = { executed: false, proposed: true, note: 'Guarded: proposed, awaiting your on-device signature.' }
    } else {
      const since = Date.now() - lastSwapAt
      if (since < swapCooldownMs()) {
        result.swap = { executed: false, error: `Rate-limited: one swap per ${swapCooldownMs() / 1000}s (try again in ${Math.ceil((swapCooldownMs() - since) / 1000)}s).` }
      } else {
        lastSwapAt = Date.now()
        result.swap = await executeSwap(ctx)
      }
    }
  }
  result.audit = await auditToHcs({
    at: new Date().toISOString(),
    agent: 'cropsfi-hedera-defi-agent',
    account: ctx?.accountId ?? null,
    decision,
    reason,
    score,
    skills: result.skills,
    weights,
    breakdown,
    guarded,
    signal,
    swap: result.swap ?? null,
  }, ctx)
  return result
}
