import { WalletChain } from '@tatumio/wallet-sdk'

/** BSC is EVM but not yet in @tatumio/wallet-sdk WalletChain enum — CAIP-2 id still works with Portal. */
export const BSC_WALLET_CHAIN = 'eip155:56' as WalletChain

const WALLET_CHAIN_BY_ID: Record<string, WalletChain> = {
  'bsc-mainnet': BSC_WALLET_CHAIN,
  'base-mainnet': WalletChain.BASE_MAINNET,
  'ethereum-mainnet': WalletChain.ETHEREUM_MAINNET,
  'arb-one-mainnet': WalletChain.ARBITRUM_MAINNET,
  'polygon-mainnet': WalletChain.POLYGON_MAINNET,
  'monad-mainnet': WalletChain.MONAD_MAINNET,
}

const FALLBACK_CHAIN_ID: Record<string, number> = {
  'bsc-mainnet': 56,
  'base-mainnet': 8453,
  'ethereum-mainnet': 1,
  'arb-one-mainnet': 42161,
  'polygon-mainnet': 137,
  'monad-mainnet': 143,
}

export function walletChainForId(chain: string): WalletChain {
  return WALLET_CHAIN_BY_ID[chain] ?? BSC_WALLET_CHAIN
}

export function evmChainId(chain: string): number {
  return FALLBACK_CHAIN_ID[chain] ?? 56
}

/** Tatum REST / gateway network slug (SDK WALLET_CHAINS omits BSC). */
export const TATUM_NETWORK_BY_CHAIN: Record<string, string> = {
  'bsc-mainnet': 'bsc-mainnet',
  'base-mainnet': 'base-mainnet',
  'ethereum-mainnet': 'ethereum-mainnet',
  'arb-one-mainnet': 'arbitrum-one-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
  'monad-mainnet': 'monad-mainnet',
}

export function tatumNetworkSlug(chain: string): string {
  return TATUM_NETWORK_BY_CHAIN[chain] ?? 'bsc-mainnet'
}
