import { getAddress } from 'viem'
import { secp256k1 } from '@noble/curves/secp256k1'
import { keccak_256 } from '@noble/hashes/sha3'

/** Derive the checksummed EOA address MetaMask shows when importing a hex private key. */
export function evmAddressFromPrivateKey(privateKeyHex: string): string {
  const hex = privateKeyHex.startsWith('0x') ? privateKeyHex.slice(2) : privateKeyHex
  const publicKey = secp256k1.getPublicKey(hex, false)
  const hash = keccak_256(publicKey.subarray(1))
  const raw = `0x${[...hash.subarray(-20)].map(b => b.toString(16).padStart(2, '0')).join('')}`
  return getAddress(raw)
}
