/** Frontend chain config — keep in sync with server/chains.ts */

export interface ChainConfig {
  id: string
  label: string
  shortLabel: string
  nativeSymbol: string
  evm: boolean
  sharedEvmAddress: boolean
}

export const TARGET_TRADE_CHAIN = 'bsc-mainnet'

/** Pre-pivot chains — admin recovery only. */
export const LEGACY_DEPOSIT_SOURCE_CHAINS = new Set([
  'base-mainnet',
  'solana-mainnet',
])

export const EVM_DEPOSIT_CHAINS: ChainConfig[] = [
  { id: 'bsc-mainnet', label: 'BNB Chain', shortLabel: 'BSC', nativeSymbol: 'BNB', evm: true, sharedEvmAddress: true },
  { id: 'ethereum-mainnet', label: 'Ethereum', shortLabel: 'ETH', nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'base-mainnet', label: 'Base', shortLabel: 'Base', nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'arb-one-mainnet', label: 'Arbitrum', shortLabel: 'Arb', nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'polygon-mainnet', label: 'Polygon', shortLabel: 'POL', nativeSymbol: 'POL', evm: true, sharedEvmAddress: true },
  { id: 'monad-mainnet', label: 'Monad', shortLabel: 'Monad', nativeSymbol: 'MON', evm: true, sharedEvmAddress: true },
]

export const SOLANA_CHAIN: ChainConfig = {
  id: 'solana-mainnet',
  label: 'Solana',
  shortLabel: 'SOL',
  nativeSymbol: 'SOL',
  evm: false,
  sharedEvmAddress: false,
}

export const ALL_DEPOSIT_CHAINS = [...EVM_DEPOSIT_CHAINS, SOLANA_CHAIN]

/** Chains offered in Add Money — Ethereum-first; legacy chains omitted. */
export const ACTIVE_DEPOSIT_CHAINS = EVM_DEPOSIT_CHAINS.filter(
  c => !LEGACY_DEPOSIT_SOURCE_CHAINS.has(c.id),
)

export const DEPOSIT_ASSETS = [
  { symbol: 'USDC', name: 'USD Coin' },
  { symbol: 'USDT', name: 'Tether' },
  { symbol: 'BNB', name: 'BNB' },
  { symbol: 'ETH', name: 'Ethereum' },
  { symbol: 'WETH', name: 'Wrapped ETH' },
  { symbol: 'SOL', name: 'Solana' },
] as const

export function chainLabel(chainId: string): string {
  const c = ALL_DEPOSIT_CHAINS.find(x => x.id === chainId)
  return c?.label ?? chainId.replace('-mainnet', '')
}

export function explorerTxUrl(chain: string, hash: string): string {
  const explorers: Record<string, string> = {
    'solana-mainnet': 'https://solscan.io/tx/',
    'bsc-mainnet': 'https://bscscan.com/tx/',
    'base-mainnet': 'https://basescan.org/tx/',
    'ethereum-mainnet': 'https://etherscan.io/tx/',
    'arb-one-mainnet': 'https://arbiscan.io/tx/',
    'polygon-mainnet': 'https://polygonscan.com/tx/',
    'monad-mainnet': 'https://monadscan.com/tx/',
  }
  return `${explorers[chain] ?? 'https://bscscan.com/tx/'}${hash}`
}
