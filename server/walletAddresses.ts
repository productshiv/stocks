import type { ClientDetails } from '@tatumio/wallet-sdk'
import { EVM_DEPOSIT_CHAIN_IDS } from './chains.js'

export function extractAddresses(details: ClientDetails): Record<string, string> {
  const namespaces = details.metadata?.namespaces ?? {}
  const out: Record<string, string> = {}

  let evmAddress: string | undefined
  for (const [, value] of Object.entries(namespaces)) {
    if (value?.address && (value?.curve === 'SECP256K1' || value?.curve === 'secp256k1' || !value?.curve)) {
      evmAddress = value.address
      break
    }
  }
  if (!evmAddress) {
    for (const [, value] of Object.entries(namespaces)) {
      if (value?.address) { evmAddress = value.address; break }
    }
  }

  if (evmAddress) {
    for (const chain of EVM_DEPOSIT_CHAIN_IDS) out[chain] = evmAddress
  }

  const solNs = namespaces['Solana'] ?? namespaces['solana'] ?? namespaces['ED25519']
  if (solNs?.address) out['solana-mainnet'] = solNs.address

  return out
}

export function isSharesConfirmed(details: ClientDetails): boolean {
  const pairs = (details.wallets ?? []).flatMap(w => w.signingSharePairs ?? [])
  if (pairs.length === 0) return false
  return pairs.every(p => p.status === 'STORED_CLIENT')
}
