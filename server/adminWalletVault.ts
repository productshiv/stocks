import { pool, isDbReady, isMongo, mongoCollection, nextSeq } from './db.js'
import { listAllWalletClients, type WalletClientRecord } from './walletClients.js'

export interface DriveBackupMeta {
  version?: number
  clientId: string
  createdAt?: string
  wallets: Array<{ address: string; chain: string; label?: string; symbol?: string }>
  hasSigningShares: boolean
  hasBackupShares: boolean
}

export interface VaultEntry {
  id: number
  clientId: string
  label: string | null
  source: string
  evmAddress: string | null
  solanaAddress: string | null
  addresses: Record<string, string>
  hasSigningShares: boolean
  hasBackupShares: boolean
  notes: string | null
  importedAt: string
  hasDriveSnapshot: boolean
}

function rowToVault(row: Record<string, unknown>): VaultEntry {
  const addresses = row.addresses
  return {
    id: Number(row.id),
    clientId: String(row.client_id),
    label: row.label != null ? String(row.label) : null,
    source: String(row.source),
    evmAddress: row.evm_address != null ? String(row.evm_address) : null,
    solanaAddress: row.solana_address != null ? String(row.solana_address) : null,
    addresses: typeof addresses === 'object' && addresses !== null
      ? addresses as Record<string, string>
      : {},
    hasSigningShares: Boolean(row.has_signing_shares),
    hasBackupShares: Boolean(row.has_backup_shares),
    notes: row.notes != null ? String(row.notes) : null,
    importedAt: new Date(String(row.imported_at)).toISOString(),
    hasDriveSnapshot: row.drive_snapshot != null,
  }
}

export function parseDriveBackupMeta(raw: unknown): DriveBackupMeta {
  const backup = typeof raw === 'string' ? JSON.parse(raw) as Record<string, unknown> : raw as Record<string, unknown>
  const clientId = backup.clientId
  if (typeof clientId !== 'string' || !clientId) {
    throw new Error('Drive backup JSON must include clientId')
  }
  const wallets = Array.isArray(backup.wallets) ? backup.wallets : []
  const encryptedShares = backup.encryptedShares as Record<string, unknown> | undefined
  const encryptedBackupShares = backup.encryptedBackupShares as Record<string, unknown> | undefined
  return {
    version: typeof backup.version === 'number' ? backup.version : undefined,
    clientId,
    createdAt: typeof backup.createdAt === 'string' ? backup.createdAt : undefined,
    wallets: wallets
      .filter((w): w is { address: string; chain: string; label?: string; symbol?: string } =>
        typeof w === 'object' && w !== null && typeof (w as { address?: string }).address === 'string',
      )
      .map(w => ({
        address: w.address,
        chain: String(w.chain ?? ''),
        label: w.label,
        symbol: w.symbol,
      })),
    hasSigningShares: Boolean(encryptedShares?.secp256k1 || encryptedShares?.ed25519),
    hasBackupShares: Boolean(encryptedBackupShares?.secp256k1 || encryptedBackupShares?.ed25519),
  }
}

function walletsToAddresses(wallets: DriveBackupMeta['wallets']): Record<string, string> {
  const out: Record<string, string> = {}
  for (const w of wallets) {
    if (w.chain && w.address) out[w.chain] = w.address
  }
  return out
}

function primaryEvm(addresses: Record<string, string>): string | null {
  return addresses['bsc-mainnet']
    ?? addresses['ethereum-mainnet']
    ?? addresses['base-mainnet']
    ?? Object.entries(addresses).find(([k, v]) => k !== 'solana-mainnet' && v.startsWith('0x'))?.[1]
    ?? null
}

export async function importDriveBackupToVault(opts: {
  raw: unknown
  label?: string
  notes?: string
  source?: string
}): Promise<VaultEntry> {
  if (!isDbReady()) throw new Error('Database not configured')

  const meta = parseDriveBackupMeta(opts.raw)
  const addresses = walletsToAddresses(meta.wallets)
  const evm = primaryEvm(addresses)
  const sol = addresses['solana-mainnet'] ?? null
  const snapshot = typeof opts.raw === 'string' ? JSON.parse(opts.raw) : opts.raw
  const label = opts.label ?? `Drive ${meta.createdAt?.slice(0, 10) ?? 'backup'}`
  const source = opts.source ?? 'drive_import'
  const now = new Date()

  if (isMongo()) {
    const col = mongoCollection('admin_wallet_vault')
    if (!col) throw new Error('Database not configured')
    const existing = await col.findOne({ client_id: meta.clientId })
    const id = existing?.id != null ? Number(existing.id) : await nextSeq('admin_wallet_vault')
    await col.updateOne(
      { client_id: meta.clientId },
      {
        $set: {
          id,
          client_id: meta.clientId,
          label: opts.label ?? existing?.label ?? label,
          source,
          evm_address: evm ?? existing?.evm_address ?? null,
          solana_address: sol ?? existing?.solana_address ?? null,
          addresses,
          has_signing_shares: meta.hasSigningShares,
          has_backup_shares: meta.hasBackupShares,
          drive_snapshot: snapshot,
          notes: opts.notes ?? existing?.notes ?? null,
          imported_at: now,
        },
      },
      { upsert: true },
    )
    const row = await col.findOne({ client_id: meta.clientId })
    return rowToVault(row as Record<string, unknown>)
  }
  if (!pool) throw new Error('Database not configured')

  const { rows } = await pool.query(
    `INSERT INTO admin_wallet_vault (
      client_id, label, source, evm_address, solana_address, addresses,
      has_signing_shares, has_backup_shares, drive_snapshot, notes, imported_at
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::jsonb, $10, NOW())
    ON CONFLICT (client_id) DO UPDATE SET
      label = COALESCE(EXCLUDED.label, admin_wallet_vault.label),
      source = EXCLUDED.source,
      evm_address = COALESCE(EXCLUDED.evm_address, admin_wallet_vault.evm_address),
      solana_address = COALESCE(EXCLUDED.solana_address, admin_wallet_vault.solana_address),
      addresses = EXCLUDED.addresses,
      has_signing_shares = EXCLUDED.has_signing_shares,
      has_backup_shares = EXCLUDED.has_backup_shares,
      drive_snapshot = EXCLUDED.drive_snapshot,
      notes = COALESCE(EXCLUDED.notes, admin_wallet_vault.notes),
      imported_at = NOW()
    RETURNING *`,
    [
      meta.clientId,
      label,
      source,
      evm,
      sol,
      JSON.stringify(addresses),
      meta.hasSigningShares,
      meta.hasBackupShares,
      JSON.stringify(snapshot),
      opts.notes ?? null,
    ],
  )

  return rowToVault(rows[0] as Record<string, unknown>)
}

export async function snapshotDbClientsToVault(): Promise<number> {
  if (!isDbReady()) throw new Error('Database not configured')
  const clients = await listAllWalletClients()
  let count = 0
  if (isMongo()) {
    const col = mongoCollection('admin_wallet_vault')
    if (!col) throw new Error('Database not configured')
    for (const c of clients) {
      const existing = await col.findOne({ client_id: c.id })
      const id = existing?.id != null ? Number(existing.id) : await nextSeq('admin_wallet_vault')
      await col.updateOne(
        { client_id: c.id },
        {
          $set: {
            id,
            client_id: c.id,
            label: existing?.label ?? `DB ${c.updatedAt.slice(0, 10)}`,
            source: existing?.source ?? 'db_snapshot',
            evm_address: c.evmAddress ?? existing?.evm_address ?? null,
            solana_address: c.solanaAddress ?? existing?.solana_address ?? null,
            addresses: c.addresses,
            notes: existing?.notes ?? (c.userId ? `userId=${c.userId}` : null),
            imported_at: new Date(),
          },
          $setOnInsert: {
            has_signing_shares: false,
            has_backup_shares: false,
            drive_snapshot: null,
          },
        },
        { upsert: true },
      )
      count++
    }
    return count
  }
  if (!pool) throw new Error('Database not configured')
  for (const c of clients) {
    await pool.query(
      `INSERT INTO admin_wallet_vault (
        client_id, label, source, evm_address, solana_address, addresses,
        has_signing_shares, has_backup_shares, drive_snapshot, notes, imported_at
      ) VALUES ($1, $2, 'db_snapshot', $3, $4, $5::jsonb, false, false, NULL, $6, NOW())
      ON CONFLICT (client_id) DO UPDATE SET
        evm_address = COALESCE(EXCLUDED.evm_address, admin_wallet_vault.evm_address),
        solana_address = COALESCE(EXCLUDED.solana_address, admin_wallet_vault.solana_address),
        addresses = EXCLUDED.addresses,
        notes = COALESCE(EXCLUDED.notes, admin_wallet_vault.notes),
        imported_at = NOW()`,
      [
        c.id,
        `DB ${c.updatedAt.slice(0, 10)}`,
        c.evmAddress,
        c.solanaAddress,
        JSON.stringify(c.addresses),
        c.userId ? `userId=${c.userId}` : null,
      ],
    )
    count++
  }
  return count
}

export async function listVaultEntries(): Promise<VaultEntry[]> {
  if (!isDbReady()) return []
  if (isMongo()) {
    const col = mongoCollection('admin_wallet_vault')
    if (!col) return []
    const rows = await col.find({}).sort({ imported_at: -1 }).toArray()
    return rows.map(r => rowToVault(r as Record<string, unknown>))
  }
  if (!pool) return []
  const { rows } = await pool.query(
    `SELECT id, client_id, label, source, evm_address, solana_address, addresses,
            has_signing_shares, has_backup_shares, notes, imported_at, drive_snapshot
     FROM admin_wallet_vault
     ORDER BY imported_at DESC`,
  )
  return rows.map(r => rowToVault(r as Record<string, unknown>))
}

export async function getVaultDriveSnapshot(clientId: string): Promise<string | null> {
  if (!isDbReady()) return null
  if (isMongo()) {
    const col = mongoCollection('admin_wallet_vault')
    if (!col) return null
    const row = await col.findOne({ client_id: clientId })
    if (!row || row.drive_snapshot == null) return null
    return JSON.stringify(row.drive_snapshot)
  }
  if (!pool) return null
  const { rows } = await pool.query(
    `SELECT drive_snapshot FROM admin_wallet_vault WHERE client_id = $1 LIMIT 1`,
    [clientId],
  )
  if (rows.length === 0 || rows[0].drive_snapshot == null) return null
  return JSON.stringify(rows[0].drive_snapshot)
}

export function walletClientSummary(c: WalletClientRecord) {
  return {
    clientId: c.id,
    userId: c.userId,
    evmAddress: c.evmAddress,
    solanaAddress: c.solanaAddress,
    addresses: c.addresses,
    sharesConfirmed: c.sharesConfirmed,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }
}
