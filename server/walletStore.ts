import {
  upsertWalletClient,
  fetchWalletClient,
  fetchWalletClientByEvm,
  updateWalletClientMeta,
  markWalletActive,
  type WalletClientRecord,
} from './walletClients.js'

export interface ClientRecord {
  id: string
  clientApiKey: string | null
  sharesConfirmed: boolean
  createdAt: string
  userId?: string | null
  addresses?: Record<string, string>
}

const memory = new Map<string, ClientRecord>()

function fromDb(row: WalletClientRecord): ClientRecord {
  return {
    id: row.id,
    clientApiKey: row.clientApiKey,
    sharesConfirmed: row.sharesConfirmed,
    createdAt: row.createdAt,
    userId: row.userId,
    addresses: row.addresses,
  }
}

function cache(record: ClientRecord) {
  memory.set(record.id, record)
}

export const walletStore = {
  cache,

  async get(clientId: string): Promise<ClientRecord | undefined> {
    const cached = memory.get(clientId)
    if (cached) return cached

    const row = await fetchWalletClient(clientId)
    if (!row) return undefined

    const record = fromDb(row)
    cache(record)
    return record
  },

  async getByEvmAddress(evmAddress: string): Promise<ClientRecord | undefined> {
    const row = await fetchWalletClientByEvm(evmAddress)
    if (!row) return undefined
    const record = fromDb(row)
    cache(record)
    return record
  },

  async set(record: ClientRecord) {
    cache(record)
    await upsertWalletClient({
      id: record.id,
      clientApiKey: record.clientApiKey,
      userId: record.userId,
      addresses: record.addresses ?? {},
      sharesConfirmed: record.sharesConfirmed,
    })
  },

  async confirm(
    clientId: string,
    meta?: { userId?: string | null; addresses?: Record<string, string> },
  ) {
    const rec = memory.get(clientId) ?? await this.get(clientId)
    if (rec) {
      rec.sharesConfirmed = true
      if (meta?.userId) rec.userId = meta.userId
      if (meta?.addresses) rec.addresses = meta.addresses
      cache(rec)
    }
    await updateWalletClientMeta(clientId, {
      sharesConfirmed: true,
      userId: meta?.userId,
      addresses: meta?.addresses,
    })
    // Confirm runs only on deliberate wallet create/upgrade — stamp this as the
    // user's active wallet so other devices can detect they're on a stale one.
    if (meta?.userId) await markWalletActive(clientId)
  },

  async syncMeta(
    clientId: string,
    meta: { userId?: string | null; addresses?: Record<string, string> },
  ) {
    const rec = await this.get(clientId)
    if (rec) {
      if (meta.userId) rec.userId = meta.userId
      if (meta.addresses) rec.addresses = meta.addresses
      cache(rec)
    }
    await updateWalletClientMeta(clientId, meta)
  },
}
