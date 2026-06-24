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

    const isEvm = notification.address.startsWith('0x')
    const addr = isEvm ? notification.address.toLowerCase() : notification.address
    const forAddress = notifications.filter(n => {
      const nAddr = n.address.startsWith('0x') ? n.address.toLowerCase() : n.address
      return nAddr === addr
    })
    if (forAddress.length > MAX_PER_ADDRESS) {
      const drop = forAddress.slice(MAX_PER_ADDRESS)
      for (const d of drop) {
        const idx = notifications.indexOf(d)
        if (idx >= 0) notifications.splice(idx, 1)
      }
    }

    return item
  },

  listForAddresses(addresses: string[], since?: string): StoredNotification[] {
    const normalized = addresses.map(a => (a.startsWith('0x') ? a.toLowerCase() : a))
    return notifications.filter(n => {
      const nAddr = n.address.startsWith('0x') ? n.address.toLowerCase() : n.address
      if (!normalized.includes(nAddr)) return false
      if (since && n.createdAt <= since) return false
      return true
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },

  listForAddress(address: string, since?: string): StoredNotification[] {
    return this.listForAddresses([address], since)
  },

  markRead(addresses: string[], ids?: string[]) {
    const normalized = addresses.map(a => (a.startsWith('0x') ? a.toLowerCase() : a))
    for (const n of notifications) {
      const nAddr = n.address.startsWith('0x') ? n.address.toLowerCase() : n.address
      if (!normalized.includes(nAddr)) continue
      if (!ids || ids.includes(n.id)) n.read = true
    }
  },

  unreadCount(addresses: string[]): number {
    return this.listForAddresses(addresses).filter(n => !n.read).length
  },
}
