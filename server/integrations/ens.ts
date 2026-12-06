// ENS integration — agent identity + resolution.
//
// ENS track framing: AI agents need persistent, human-readable identities. The
// Stonks agent is published under an ENS name whose text records declare how to
// reach it (MCP endpoint), what it does, and how it prefers to be paid — so other
// agents/apps can find, verify, and pay it. We resolve live (no hard-coded values).
//
// Records follow the ENS "agent" text-record conventions (ENSIP-26) plus standard
// keys; see AGENT_RECORD_KEYS below.
import { createPublicClient, createWalletClient, http, namehash, type Address } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet, sepolia } from 'viem/chains'

/** ENS network for the agent name: 'sepolia' (default, testnet) or 'mainnet'. */
export function ensNetwork(): 'sepolia' | 'mainnet' {
  return (process.env.ENS_NETWORK ?? 'sepolia').toLowerCase() === 'mainnet' ? 'mainnet' : 'sepolia'
}

/**
 * ENSv2 UniversalResolverV2 — required to resolve ENSv2 names. viem's bundled chain
 * config still points at the ENSv1 universal resolver, so we pass V2 explicitly.
 * Overridable via ENS_UNIVERSAL_RESOLVER. (Addresses from docs.ens.domains deployments.)
 */
function universalResolver(net: 'sepolia' | 'mainnet'): Address {
  const override = process.env.ENS_UNIVERSAL_RESOLVER?.trim()
  if (override) return override as Address
  return net === 'mainnet'
    ? '0x06fdd07f007adac667177b46ab2eb9a75132cfd5'
    : '0x24e1d8e068620b647ca097f961a61055f4f42d72'
}

function rpcFor(net: 'sepolia' | 'mainnet'): string {
  const apiKey = process.env.TATUM_API_KEY ?? ''
  const host = net === 'mainnet' ? 'ethereum-mainnet' : 'ethereum-sepolia'
  // Tatum gateway keeps the project's roots even for ENS resolution.
  return `https://${host}.gateway.tatum.io/${apiKey}`
}

function publicClientFor(net: 'sepolia' | 'mainnet') {
  return createPublicClient({
    chain: net === 'mainnet' ? mainnet : sepolia,
    transport: http(rpcFor(net)),
  })
}

/**
 * Agent text-record keys (ENSIP-26). `agent-context` is the entry point; the
 * `agent-endpoint[<protocol>]` keys advertise how to reach the agent. We also read a
 * couple of common ENS keys for display. (payment-preference / ENSIP-31 is a data
 * record, not a text record, so it is not read here.)
 */
export const AGENT_RECORD_KEYS = [
  'agent-context',        // ENSIP-26 entry point (text/markdown/json)
  'agent-endpoint[mcp]',  // ENSIP-26 MCP endpoint URL
  'agent-endpoint[a2a]',  // ENSIP-26 agent-to-agent endpoint
  'agent-endpoint[web]',  // ENSIP-26 web endpoint
  'description',
  'url',
] as const

export interface EnsResolution {
  query: string
  address: string | null
  name: string | null
  network: 'sepolia' | 'mainnet'
}

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/

/** Resolve an ENS name to an address, or reverse-resolve an address to a name. */
export async function resolveEns(query: string, net = ensNetwork()): Promise<EnsResolution> {
  const client = publicClientFor(net)
  const universalResolverAddress = universalResolver(net)
  const q = query.trim()
  if (ADDRESS_RE.test(q)) {
    const name = await client.getEnsName({ address: q as Address, universalResolverAddress }).catch(() => null)
    return { query: q, address: q, name, network: net }
  }
  const address = await client.getEnsAddress({ name: q, universalResolverAddress }).catch(() => null)
  return { query: q, address: address ?? null, name: q, network: net }
}

/** Canonical ERC-8004 Identity Registry per network (github.com/erc-8004). */
const ERC8004_REGISTRY: Record<'sepolia' | 'mainnet', { chainId: number; address: Address }> = {
  mainnet: { chainId: 1, address: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432' },
  sepolia: { chainId: 11155111, address: '0x8004A818BFB912233c491871b3d84c89A494BD9e' },
}

const ERC8004_ABI = [
  { type: 'function', name: 'ownerOf', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ name: '', type: 'address' }] },
  { type: 'function', name: 'tokenURI', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ name: '', type: 'string' }] },
] as const

/** Encode an EVM chain+address as an ERC-7930 interoperable address (as ENSIP-25 uses). */
export function erc7930Evm(chainId: number, address: Address): string {
  let ref = chainId.toString(16)
  if (ref.length % 2) ref = `0${ref}`
  const refLen = (ref.length / 2).toString(16).padStart(2, '0')
  const addr = address.toLowerCase().replace(/^0x/, '')
  return `0x0001${'0000'}${refLen}${ref}14${addr}`
}

export interface AgentRegistration {
  configured: boolean
  registry: string | null
  agentId: string | null
  recordKey: string | null
  recordSet: boolean
  onchain: { owner: string | null; uri: string | null } | null
  verified: boolean
}

/**
 * ENSIP-25: verify the agent's ENS name attests to its ERC-8004 registry entry.
 * Reads the `agent-registration[<registry>][<agentId>]` text record AND cross-checks
 * the agent exists on-chain in the registry (ownerOf/tokenURI).
 */
export async function verifyAgentRegistration(net = ensNetwork()): Promise<AgentRegistration> {
  const name = process.env.AGENT_ENS_NAME?.trim()
  const agentId = process.env.AGENT_ERC8004_ID?.trim()
  const empty: AgentRegistration = { configured: false, registry: null, agentId: null, recordKey: null, recordSet: false, onchain: null, verified: false }
  if (!name || !agentId) return empty

  const reg = ERC8004_REGISTRY[net]
  const registry7930 = process.env.AGENT_ERC8004_REGISTRY?.trim() || erc7930Evm(reg.chainId, reg.address)
  const recordKey = `agent-registration[${registry7930}][${agentId}]`

  const client = publicClientFor(net)
  const universalResolverAddress = universalResolver(net)
  const recordValue = await client.getEnsText({ name, key: recordKey, universalResolverAddress }).catch(() => null)
  const recordSet = Boolean(recordValue && recordValue.length > 0)

  let onchain: { owner: string | null; uri: string | null } | null = null
  try {
    const [owner, uri] = await Promise.all([
      client.readContract({ address: reg.address, abi: ERC8004_ABI, functionName: 'ownerOf', args: [BigInt(agentId)] }).catch(() => null),
      client.readContract({ address: reg.address, abi: ERC8004_ABI, functionName: 'tokenURI', args: [BigInt(agentId)] }).catch(() => null),
    ])
    onchain = { owner: owner ? String(owner) : null, uri: uri ? String(uri) : null }
  } catch { onchain = null }

  return {
    configured: true,
    registry: registry7930,
    agentId,
    recordKey,
    recordSet,
    onchain,
    verified: recordSet && Boolean(onchain?.owner),
  }
}

export interface AgentIdentity {
  name: string | null
  network: 'sepolia' | 'mainnet'
  address: string | null
  records: Record<string, string>
  resolves: boolean
  registration?: AgentRegistration
}

/** Read the agent's live ENS identity + text records. No hard-coded values. */
export async function getAgentIdentity(): Promise<AgentIdentity> {
  const net = ensNetwork()
  const name = process.env.AGENT_ENS_NAME?.trim() || null
  if (!name) {
    return { name: null, network: net, address: null, records: {}, resolves: false }
  }
  const client = publicClientFor(net)
  const universalResolverAddress = universalResolver(net)
  const address = await client.getEnsAddress({ name, universalResolverAddress }).catch(() => null)
  const records: Record<string, string> = {}
  await Promise.all(
    AGENT_RECORD_KEYS.map(async key => {
      const value = await client.getEnsText({ name, key, universalResolverAddress }).catch(() => null)
      if (value) records[key] = value
    }),
  )
  const registration = await verifyAgentRegistration(net).catch(() => undefined)
  return {
    name,
    network: net,
    address: address ?? null,
    records,
    resolves: Boolean(address) || Object.keys(records).length > 0,
    registration,
  }
}

const PUBLIC_RESOLVER_SET_TEXT_ABI = [
  {
    type: 'function',
    name: 'setText',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'node', type: 'bytes32' },
      { name: 'key', type: 'string' },
      { name: 'value', type: 'string' },
    ],
    outputs: [],
  },
] as const

/**
 * Write the agent's text records on its ENS resolver (setup/admin action).
 * Requires ENS_CONTROLLER_PK (owner/manager of AGENT_ENS_NAME) and the resolver
 * address (ENS_RESOLVER_ADDRESS, defaults to the public resolver on the network).
 */
export async function setAgentRecords(
  records: Record<string, string>,
): Promise<{ ok: boolean; txHashes: string[]; error?: string }> {
  const net = ensNetwork()
  const name = process.env.AGENT_ENS_NAME?.trim()
  const pk = process.env.ENS_CONTROLLER_PK?.trim()
  const resolver = process.env.ENS_RESOLVER_ADDRESS?.trim() as Address | undefined
  if (!name || !pk || !resolver) {
    return { ok: false, txHashes: [], error: 'AGENT_ENS_NAME, ENS_CONTROLLER_PK and ENS_RESOLVER_ADDRESS required' }
  }
  const account = privateKeyToAccount(pk.startsWith('0x') ? (pk as `0x${string}`) : `0x${pk}`)
  const wallet = createWalletClient({
    account,
    chain: net === 'mainnet' ? mainnet : sepolia,
    transport: http(rpcFor(net)),
  })
  const node = namehash(name)
  const txHashes: string[] = []
  try {
    for (const [key, value] of Object.entries(records)) {
      const hash = await wallet.writeContract({
        address: resolver,
        abi: PUBLIC_RESOLVER_SET_TEXT_ABI,
        functionName: 'setText',
        args: [node, key, value],
      })
      txHashes.push(hash)
    }
    return { ok: true, txHashes }
  } catch (err) {
    return { ok: false, txHashes, error: err instanceof Error ? err.message : 'setText failed' }
  }
}
