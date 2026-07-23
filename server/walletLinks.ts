import { pool, isDbReady, isMongo, mongoCollection } from './db.js'

const memoryLinks = new Map<string, string>()

export async function linkSolanaToEvm(solanaAddress: string, evmAddress: string): Promise<void> {
  memoryLinks.set(solanaAddress, evmAddress.toLowerCase())
  if (!isDbReady()) return
  if (isMongo()) {
    const col = mongoCollection('wallet_links')
    if (!col) return
    await col.updateOne(
      { solana_address: solanaAddress },
      { $set: { solana_address: solanaAddress, evm_address: evmAddress.toLowerCase() } },
      { upsert: true },
    )
    return
  }
  if (!pool) return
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
  if (!isDbReady()) return null
  if (isMongo()) {
    const col = mongoCollection<{ solana_address: string; evm_address: string }>('wallet_links')
    if (!col) return null
    const row = await col.findOne({ solana_address: solanaAddress })
    const evm = row?.evm_address ?? null
    if (evm) memoryLinks.set(solanaAddress, evm)
    return evm
  }
  if (!pool) return null
  const { rows } = await pool.query<{ evm_address: string }>(
    'SELECT evm_address FROM wallet_links WHERE solana_address = $1 LIMIT 1',
    [solanaAddress],
  )
  const evm = rows[0]?.evm_address ?? null
  if (evm) memoryLinks.set(solanaAddress, evm)
  return evm
}

export async function loadWalletLinks(): Promise<void> {
  if (!isDbReady()) return
  if (isMongo()) {
    const col = mongoCollection<{ solana_address: string; evm_address: string }>('wallet_links')
    if (!col) return
    const rows = await col.find({}).toArray()
    for (const row of rows) {
      memoryLinks.set(row.solana_address, row.evm_address)
    }
    return
  }
  if (!pool) return
  const { rows } = await pool.query<{ solana_address: string; evm_address: string }>(
    'SELECT solana_address, evm_address FROM wallet_links',
  )
  for (const row of rows) {
    memoryLinks.set(row.solana_address, row.evm_address)
  }
}
