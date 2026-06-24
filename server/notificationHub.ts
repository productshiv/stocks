import type { Request, Response } from 'express'
import type { StoredNotification } from './notificationStore.js'

interface StreamClient {
  res: Response
  addresses: Set<string>
}

const clients: StreamClient[] = []

function normalizeAddr(address: string): string {
  return address.startsWith('0x') ? address.toLowerCase() : address
}

export function registerNotificationStream(
  req: Request,
  res: Response,
  addresses: string[],
): void {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const client: StreamClient = {
    res,
    addresses: new Set(addresses.map(normalizeAddr)),
  }
  clients.push(client)

  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`)

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n')
    } catch {
      clearInterval(heartbeat)
    }
  }, 25_000)

  req.on('close', () => {
    clearInterval(heartbeat)
    const idx = clients.indexOf(client)
    if (idx >= 0) clients.splice(idx, 1)
  })
}

export function broadcastNotification(notification: StoredNotification): void {
  const addr = normalizeAddr(notification.address)
  const payload = JSON.stringify({
    type: 'notification',
    notification: {
      id: notification.id,
      address: notification.address,
      kind: notification.kind,
      title: notification.title,
      message: notification.message,
      symbol: notification.symbol,
      amount: notification.amount,
      txId: notification.txId,
      chain: notification.chain,
      read: notification.read,
      createdAt: notification.createdAt,
    },
  })

  for (const client of clients) {
    if (!client.addresses.has(addr)) continue
    try {
      client.res.write(`data: ${payload}\n\n`)
    } catch {
      // Client disconnected — cleaned up on close
    }
  }
}
