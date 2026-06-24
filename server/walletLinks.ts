import { pool, isDbReady } from './db.js'

const memoryLinks = new Map<string, string>()

export async function linkSolanaToEvm(solanaAddress: string, evmAddress: string): Promise<void> {
  memoryLinks.set(solanaAddress, evmAddress.toLowerCase())
  if (!pool || !isDbReady()) return
  await pool.query(
    `INSERT INTO wallet_links (solana_address, evm_address)
     VALUES ($1, $2)
     ON CONFLICT (solana_address) DO UPDATE SET evm_address = EXCLUDED.evm_address`,
    [solanaAddress, evmAddress.toLowerCase()],
  )
}

export async function evmForSolana(solanaAddress: string): Promise<string | null> {
  const mem = memoryLinks.get(solanaAddress)
  if (mem) return mem
  if (!pool || !isDbReady()) return null
  const { rows } = await pool.query<{ evm_address: string }>(
    'SELECT evm_address FROM wallet_links WHERE solana_address = $1 LIMIT 1',
    [solanaAddress],
  )
  const evm = rows[0]?.evm_address ?? null
  if (evm) memoryLinks.set(solanaAddress, evm)
  return evm
}

export async function loadWalletLinks(): Promise<void> {
  if (!pool || !isDbReady()) return
  const { rows } = await pool.query<{ solana_address: string; evm_address: string }>(
    'SELECT solana_address, evm_address FROM wallet_links',
  )
  for (const row of rows) {
    memoryLinks.set(row.solana_address, row.evm_address)
  }
}
