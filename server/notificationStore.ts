export type NotificationKind = 'deposit' | 'withdrawal' | 'activity'

export interface StoredNotification {
  id: string
  address: string
  kind: NotificationKind
  title: string
  message: string
  symbol: string
  amount: string
  txId: string | null
  chain: string
  read: boolean
  createdAt: string
}

const MAX_PER_ADDRESS = 50
const notifications: StoredNotification[] = []
const subscribedAddresses = new Set<string>()

function normalizeAddress(address: string): string {
  return address.toLowerCase()
}

export const notificationStore = {
  isSubscribed(address: string): boolean {
    return subscribedAddresses.has(normalizeAddress(address))
  },

  markSubscribed(address: string) {
    subscribedAddresses.add(normalizeAddress(address))
  },

  add(notification: Omit<StoredNotification, 'id' | 'read' | 'createdAt'>): StoredNotification {
    const item: StoredNotification = {
      ...notification,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      read: false,
      createdAt: new Date().toISOString(),
    }
    notifications.unshift(item)

    const addr = normalizeAddress(notification.address)
    const forAddress = notifications.filter(n => normalizeAddress(n.address) === addr)
    if (forAddress.length > MAX_PER_ADDRESS) {
      const drop = forAddress.slice(MAX_PER_ADDRESS)
      for (const d of drop) {
        const idx = notifications.indexOf(d)
        if (idx >= 0) notifications.splice(idx, 1)
      }
    }

    return item
  },

  listForAddress(address: string, since?: string): StoredNotification[] {
    const addr = normalizeAddress(address)
    return notifications.filter(n => {
      if (normalizeAddress(n.address) !== addr) return false
      if (since && n.createdAt <= since) return false
      return true
    })
  },

  markRead(address: string, ids?: string[]) {
    const addr = normalizeAddress(address)
    for (const n of notifications) {
      if (normalizeAddress(n.address) !== addr) continue
      if (!ids || ids.includes(n.id)) n.read = true
    }
  },

  unreadCount(address: string): number {
    return this.listForAddress(address).filter(n => !n.read).length
  },
}
