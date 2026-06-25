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
  const toastedIds = useRef(new Set<string>())

  const pushToast = useCallback((n: AppNotification) => {
    if (toastedIds.current.has(n.id)) return
    toastedIds.current.add(n.id)
    setToasts(prev => [n, ...prev.filter(t => t.id !== n.id)].slice(0, 5))
  }, [])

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

      // Bell can show unread from before this tab opened — surface them as popups too.
      const unread = data.notifications.filter(n => !n.read)
      for (const n of unread.slice(0, 3)) {
        pushToast(n)
      }
    } catch {
      // Ignore transient load errors
    }
  }, [evmAddress, solanaAddress, enabled, pushToast])

  const handleIncoming = useCallback((n: AppNotification) => {
    if (seenIds.current.has(n.id)) return
    seenIds.current.add(n.id)

    setNotifications(prev => [n, ...prev])
    setUnreadCount(c => c + 1)
    pushToast(n)

    if (n.kind === 'deposit') {
      dispatchDepositRefresh()
    }
  }, [pushToast])

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
    if (evmAddress) {
      void markNotificationsRead(evmAddress, [id], solanaAddress || undefined).catch(() => {})
    }
    setUnreadCount(c => Math.max(0, c - 1))
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, read: true } : n)))
  }, [evmAddress, solanaAddress])

  const markAllRead = useCallback(async () => {
    if (!evmAddress) return
    try {
      await markNotificationsRead(evmAddress, undefined, solanaAddress || undefined)
      setUnreadCount(0)
      setNotifications(prev => prev.map(n => ({ ...n, read: true })))
      setToasts([])
    } catch {
      // ignore
    }
  }, [evmAddress, solanaAddress])

  useEffect(() => {
    if (!evmAddress || !enabled) return

    seenIds.current.clear()
    toastedIds.current.clear()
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
