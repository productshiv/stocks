import type { ProvisionedWallet } from '../contexts/AuthContext'

export function getEvmAddress(wallets: ProvisionedWallet[]): string {
  return wallets.find(w => w.chain === 'bsc-mainnet')?.address
    ?? wallets.find(w => w.chain === 'ethereum-mainnet')?.address
    ?? wallets.find(w => w.address.startsWith('0x'))?.address
    ?? ''
}

export function getSolanaAddress(wallets: ProvisionedWallet[]): string {
  return wallets.find(w => w.chain === 'solana-mainnet')?.address ?? ''
}
