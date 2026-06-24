import { useState, useEffect, useCallback, useRef } from 'react'
import { fetchNotifications, subscribeDepositAlerts, markNotificationsRead } from '../lib/api'
import { dispatchDepositRefresh } from '../lib/depositEvents'
import type { AppNotification } from '../types'

export function useNotifications(
  evmAddress: string | undefined,
  solanaAddress: string | undefined,
  enabled: boolean,
) {
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [toasts, setToasts] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [subscribed, setSubscribed] = useState(false)
  const seenIds = useRef(new Set<string>())
  const sessionStart = useRef(new Date().toISOString())

  const subscribe = useCallback(async () => {
    if (!evmAddress || !enabled) return
    try {
      const result = await subscribeDepositAlerts(evmAddress, solanaAddress || undefined)
      setSubscribed(result.subscribed)
      return result
    } catch {
      return null
    }
  }, [evmAddress, solanaAddress, enabled])

  const hydrate = useCallback(async () => {
    if (!evmAddress || !enabled) return
    try {
      const data = await fetchNotifications(evmAddress, solanaAddress || undefined)
      setSubscribed(data.subscribed)
      setUnreadCount(data.unreadCount)
      setNotifications(data.notifications)
      for (const n of data.notifications) seenIds.current.add(n.id)
    } catch {
      // Ignore transient load errors
    }
  }, [evmAddress, solanaAddress, enabled])

  const handleIncoming = useCallback((n: AppNotification) => {
    if (seenIds.current.has(n.id)) return
    seenIds.current.add(n.id)

    setNotifications(prev => [n, ...prev])
    setUnreadCount(c => c + 1)

    if (n.createdAt >= sessionStart.current) {
      setToasts(prev => [n, ...prev].slice(0, 5))
      if (n.kind === 'deposit') {
        dispatchDepositRefresh()
      }
    }
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
    if (evmAddress) {
      void markNotificationsRead(evmAddress, [id], solanaAddress || undefined).catch(() => {})
    }
    setUnreadCount(c => Math.max(0, c - 1))
  }, [evmAddress, solanaAddress])

  const markAllRead = useCallback(async () => {
    if (!evmAddress) return
    try {
      await markNotificationsRead(evmAddress, undefined, solanaAddress || undefined)
      setUnreadCount(0)
      setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    } catch {
      // ignore
    }
  }, [evmAddress, solanaAddress])

  useEffect(() => {
    if (!evmAddress || !enabled) return

    seenIds.current.clear()
    sessionStart.current = new Date().toISOString()
    setNotifications([])
    setToasts([])

    void subscribe()
    void hydrate()

    const params = new URLSearchParams({ address: evmAddress })
    if (solanaAddress) params.set('solanaAddress', solanaAddress)

    const es = new EventSource(`/api/notifications/stream?${params}`)

    es.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type?: string
          notification?: AppNotification
        }
        if (msg.type === 'notification' && msg.notification) {
          handleIncoming(msg.notification)
        }
      } catch {
        // Ignore malformed events
      }
    }

    es.onerror = () => {
      // EventSource reconnects automatically
    }

    return () => {
      es.close()
    }
  }, [evmAddress, solanaAddress, enabled, subscribe, hydrate, handleIncoming])

  return {
    notifications,
    toasts,
    unreadCount,
    subscribed,
    dismissToast,
    markAllRead,
    subscribe,
    refresh: hydrate,
  }
}
