// In-memory store for Tatum MPC wallet client records.
// In production, persist this to a database so the clientApiKey survives server restarts.

export interface ClientRecord {
  id: string
  clientApiKey: string
  sharesConfirmed: boolean
  createdAt: string
}

const store = new Map<string, ClientRecord>()

export const walletStore = {
  set(record: ClientRecord) {
    store.set(record.id, record)
  },
  get(clientId: string): ClientRecord | undefined {
    return store.get(clientId)
  },
  confirm(clientId: string) {
    const rec = store.get(clientId)
    if (rec) { rec.sharesConfirmed = true; store.set(clientId, rec) }
  },
}
