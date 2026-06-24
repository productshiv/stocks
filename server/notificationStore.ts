import { persistNotification, listNotifications, markNotificationsReadDb, unreadCountDb } from './notificationsDb.js'
import { isDbReady } from './db.js'
import { broadcastNotification } from './notificationHub.js'

export type NotificationKind = 'deposit' | 'withdrawal' | 'activity'

export interface StoredNotification {
  id: string
  address: string
  kind: NotificationKind
  title: string
  message: string
  symbol: string
  amount: string
  amountRaw: string | null
  txId: string | null
  chain: string
  contractAddress: string | null
  read: boolean
  createdAt: string
}

const MAX_PER_ADDRESS = 50
const notifications: StoredNotification[] = []
const subscribedKeys = new Set<string>()

function subscriptionKey(address: string, chain: string): string {
  const isEvm = address.startsWith('0x')
  const addr = isEvm ? address.toLowerCase() : address
  return `${chain}:${addr}`
}

function normalizeAddr(address: string): string {
  return address.startsWith('0x') ? address.toLowerCase() : address
}

function memoryList(addresses: string[], since?: string): StoredNotification[] {
  const normalized = addresses.map(normalizeAddr)
  return notifications.filter(n => {
    const nAddr = normalizeAddr(n.address)
    if (!normalized.includes(nAddr)) return false
    if (since && n.createdAt <= since) return false
    return true
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export const notificationStore = {
  isSubscribed(address: string, chain = 'ethereum-mainnet'): boolean {
    return subscribedKeys.has(subscriptionKey(address, chain))
  },

  isSubscribedAny(evmAddress: string, solanaAddress?: string | null): boolean {
    const evm = evmAddress.toLowerCase()
    const hasEvm = [...subscribedKeys].some(k => k.endsWith(`:${evm}`))
    if (hasEvm) return true
    if (solanaAddress) {
      return subscribedKeys.has(subscriptionKey(solanaAddress, 'solana-mainnet'))
    }
    return false
  },

  markSubscribed(address: string, chain = 'ethereum-mainnet') {
    subscribedKeys.add(subscriptionKey(address, chain))
  },

  add(notification: Omit<StoredNotification, 'id' | 'read' | 'createdAt'>): StoredNotification {
    const item: StoredNotification = {
      ...notification,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      read: false,
      createdAt: new Date().toISOString(),
    }
    notifications.unshift(item)

    const addr = normalizeAddr(notification.address)
    const forAddress = notifications.filter(n => normalizeAddr(n.address) === addr)
    if (forAddress.length > MAX_PER_ADDRESS) {
      const drop = forAddress.slice(MAX_PER_ADDRESS)
      for (const d of drop) {
        const idx = notifications.indexOf(d)
        if (idx >= 0) notifications.splice(idx, 1)
      }
    }

    if (isDbReady()) {
      void persistNotification(item).catch(err =>
        console.warn('[notifications] persist failed:', err instanceof Error ? err.message : err),
      )
    }

    broadcastNotification(item)
    return item
  },

  async listForAddresses(addresses: string[], since?: string): Promise<StoredNotification[]> {
    if (isDbReady()) {
      const fromDb = await listNotifications(addresses, since)
      if (fromDb.length > 0) return fromDb
    }
    return memoryList(addresses, since)
  },

  listForAddress(address: string, since?: string): Promise<StoredNotification[]> {
    return this.listForAddresses([address], since)
  },

  async markRead(addresses: string[], ids?: string[]) {
    if (isDbReady()) {
      await markNotificationsReadDb(addresses, ids)
    }
    const normalized = addresses.map(normalizeAddr)
    for (const n of notifications) {
      if (!normalized.includes(normalizeAddr(n.address))) continue
      if (!ids || ids.includes(n.id)) n.read = true
    }
  },

  async unreadCount(addresses: string[]): Promise<number> {
    if (isDbReady()) {
      const count = await unreadCountDb(addresses)
      if (count > 0) return count
    }
    return memoryList(addresses).filter(n => !n.read).length
  },
}
