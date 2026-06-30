import { WalletChain, getWalletChainConfig } from '@tatumio/wallet-sdk'

/** @deprecated Use WalletChain.BSC_MAINNET — kept for existing imports. */
export const BSC_WALLET_CHAIN = WalletChain.BSC_MAINNET

const WALLET_CHAIN_BY_ID: Record<string, WalletChain> = {
  'bsc-mainnet': WalletChain.BSC_MAINNET,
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
  return WALLET_CHAIN_BY_ID[chain] ?? WalletChain.BSC_MAINNET
}

export function evmChainId(chain: string): number {
  return FALLBACK_CHAIN_ID[chain] ?? 56
}

export function tatumNetworkSlug(chain: string): string {
  return getWalletChainConfig(walletChainForId(chain)).tatumNetwork
}
