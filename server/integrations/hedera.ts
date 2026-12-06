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

/** Associate the HTS output token to the operator account (required before it can
 * receive the token). Idempotent — a already-associated error is treated as success. */
async function associateOutputToken(tokenId: string): Promise<string | null> {
  const accountId = process.env.HEDERA_ACCOUNT_ID?.trim()
  const privateKey = process.env.HEDERA_PRIVATE_KEY?.trim()
  if (!accountId || !privateKey) return 'Set HEDERA_ACCOUNT_ID/HEDERA_PRIVATE_KEY to auto-associate the output token.'
  try {
    const { Client, TokenAssociateTransaction } = await import('@hashgraph/sdk')
    const client = Client.forTestnet().setOperator(accountId, privateKey)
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

export interface HederaDecisionResult {
  configured: boolean
  decision: AgentDecision
  reason: string
  signal: HederaSignal
  swap?: {
    executed: boolean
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

/**
 * Decision rule (the "smart" part — can be swapped for an LLM call). The agent
 * buys when 24h momentum is positive and below an overheated threshold, else holds.
 */
export function decide(signal: HederaSignal): { decision: AgentDecision; reason: string } {
  const ch = signal.change24h
  if (ch == null) return { decision: 'HOLD', reason: 'No 24h signal available; holding.' }
  if (ch > 0 && ch < 8) {
    return { decision: 'BUY', reason: `Positive momentum (+${ch.toFixed(2)}%) below the overheated 8% threshold — accumulate.` }
  }
  if (ch >= 8) return { decision: 'HOLD', reason: `Momentum overheated (+${ch.toFixed(2)}%); waiting for a pullback.` }
  return { decision: 'HOLD', reason: `Negative momentum (${ch.toFixed(2)}%); preserving capital.` }
}

/** Execute the DeFi action: a small SaucerSwap v2 swap on Hedera testnet. */
async function executeSwap(): Promise<NonNullable<HederaDecisionResult['swap']>> {
  const pk = process.env.HEDERA_EVM_PK?.trim()
  const router = routerAddress()
  const whbarId = process.env.HEDERA_WHBAR_ID?.trim()
  const tokenId = process.env.HEDERA_SWAP_TOKEN_ID?.trim()
  const amountHbar = process.env.HEDERA_SWAP_HBAR?.trim() || '0.01'
  if (!pk || !router || !whbarId || !tokenId) {
    return { executed: false, error: 'Set HEDERA_EVM_PK, HEDERA_DEX_ROUTER_ID, HEDERA_WHBAR_ID and HEDERA_SWAP_TOKEN_ID to execute swaps.' }
  }
  const whbar = toEvmAddress(whbarId)
  const outToken = toEvmAddress(tokenId)
  if (!whbar || !outToken) {
    return { executed: false, error: 'HEDERA_WHBAR_ID / HEDERA_SWAP_TOKEN_ID must be 0.0.x ids or 0x addresses.' }
  }
  const path = [whbar, outToken]
  // HTS: the account must be associated with the output token before it can receive it.
  const assocError = await associateOutputToken(tokenId)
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

/** Publish the decision to an HCS topic for a verifiable audit trail. */
async function auditToHcs(payload: unknown): Promise<NonNullable<HederaDecisionResult['audit']>> {
  const accountId = process.env.HEDERA_ACCOUNT_ID?.trim()
  const privateKey = process.env.HEDERA_PRIVATE_KEY?.trim()
  const topicId = process.env.HEDERA_HCS_TOPIC?.trim()
  if (!accountId || !privateKey || !topicId) {
    return { error: 'Set HEDERA_ACCOUNT_ID, HEDERA_PRIVATE_KEY and HEDERA_HCS_TOPIC for the audit trail.' }
  }
  try {
    const { Client, TopicMessageSubmitTransaction } = await import('@hashgraph/sdk')
    const client = Client.forTestnet().setOperator(accountId, privateKey)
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

/** Full decide -> act -> audit loop. */
export async function runHederaDefiAgent(signal: HederaSignal): Promise<HederaDecisionResult> {
  const { decision, reason } = decide(signal)
  const result: HederaDecisionResult = {
    configured: hederaConfigured(),
    decision,
    reason,
    signal,
  }
  if (decision === 'BUY') {
    const since = Date.now() - lastSwapAt
    if (since < swapCooldownMs()) {
      result.swap = { executed: false, error: `Rate-limited: one swap per ${swapCooldownMs() / 1000}s (try again in ${Math.ceil((swapCooldownMs() - since) / 1000)}s).` }
    } else {
      lastSwapAt = Date.now()
      result.swap = await executeSwap()
    }
  }
  result.audit = await auditToHcs({
    at: new Date().toISOString(),
    agent: 'stonks-hedera-defi-agent',
    decision,
    reason,
    signal,
    swap: result.swap ?? null,
  })
  return result
}
