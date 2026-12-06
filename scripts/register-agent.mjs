// Register the agent in the ERC-8004 Identity Registry and print the exact ENS
// text record (ENSIP-25) to set on your name.
//
// Usage:
//   AGENT_WALLET_PK=0x...            # funded EOA on the target network (becomes owner)
//   ENS_NETWORK=mainnet|sepolia      # default mainnet
//   AGENT_URI=https://.../agent.json # optional ERC-8004 registration JSON URI
//   TATUM_API_KEY=...                # RPC (or set RPC_URL=...)
//   node scripts/register-agent.mjs
import { createWalletClient, createPublicClient, http, parseEventLogs } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet, sepolia } from 'viem/chains'

const NET = (process.env.ENS_NETWORK ?? 'mainnet').toLowerCase() === 'sepolia' ? 'sepolia' : 'mainnet'
const REGISTRY = {
  mainnet: { chainId: 1, address: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432' },
  sepolia: { chainId: 11155111, address: '0x8004A818BFB912233c491871b3d84c89A494BD9e' },
}[NET]

const ABI = [
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'agentURI', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }] },
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [], outputs: [{ name: 'agentId', type: 'uint256' }] },
  { type: 'event', name: 'Registered', inputs: [
    { name: 'agentId', type: 'uint256', indexed: true },
    { name: 'agentURI', type: 'string', indexed: false },
    { name: 'owner', type: 'address', indexed: true },
  ] },
]

function erc7930Evm(chainId, address) {
  let ref = chainId.toString(16)
  if (ref.length % 2) ref = '0' + ref
  const refLen = (ref.length / 2).toString(16).padStart(2, '0')
  return `0x00010000${refLen}${ref}14${address.toLowerCase().replace(/^0x/, '')}`
}

function rpcUrl() {
  if (process.env.RPC_URL) return process.env.RPC_URL
  const key = process.env.TATUM_API_KEY
  const host = NET === 'mainnet' ? 'ethereum-mainnet' : 'ethereum-sepolia'
  if (!key) throw new Error('Set RPC_URL or TATUM_API_KEY')
  return `https://${host}.gateway.tatum.io/${key}`
}

const pk = process.env.AGENT_WALLET_PK
if (!pk) throw new Error('Set AGENT_WALLET_PK (funded EOA on ' + NET + ')')
const account = privateKeyToAccount(pk.startsWith('0x') ? pk : '0x' + pk)
const chain = NET === 'mainnet' ? mainnet : sepolia
const transport = http(rpcUrl())
const wallet = createWalletClient({ account, chain, transport })
const pub = createPublicClient({ chain, transport })

const agentURI = process.env.AGENT_URI
console.log(`[register] network=${NET} registry=${REGISTRY.address} owner=${account.address}`)
const hash = agentURI
  ? await wallet.writeContract({ address: REGISTRY.address, abi: ABI, functionName: 'register', args: [agentURI] })
  : await wallet.writeContract({ address: REGISTRY.address, abi: ABI, functionName: 'register', args: [] })
console.log(`[register] tx ${hash} — waiting for receipt…`)
const receipt = await pub.waitForTransactionReceipt({ hash })
const logs = parseEventLogs({ abi: ABI, eventName: 'Registered', logs: receipt.logs })
const agentId = logs[0]?.args?.agentId
if (agentId === undefined) throw new Error('Registered event not found — check the tx on a block explorer')

const registry7930 = erc7930Evm(REGISTRY.chainId, REGISTRY.address)
console.log('\n✅ Registered.')
console.log(`   agentId:  ${agentId}`)
console.log(`   owner:    ${account.address}`)
console.log('\nNext steps:')
console.log(`1) Set env on the server:`)
console.log(`     AGENT_ERC8004_ID=${agentId}`)
console.log(`2) On your ENS name (${process.env.AGENT_ENS_NAME ?? '<your .eth name>'}), add this TEXT record:`)
console.log(`     key:   agent-registration[${registry7930}][${agentId}]`)
console.log(`     value: 1`)
console.log(`3) (Recommended) also set:  agent-context  and  agent-endpoint[mcp] = https://<host>/mcp`)
console.log(`\nThen /api/agent/identity will show verified: true.`)
