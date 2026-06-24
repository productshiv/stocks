import { useState, useEffect, useCallback, useRef } from 'react'
import { fetchNotifications, subscribeDepositAlerts, markNotificationsRead } from '../lib/api'
import type { AppNotification } from '../types'

const POLL_MS = 8_000

export function useNotifications(address: string | undefined, enabled: boolean) {
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [toasts, setToasts] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [subscribed, setSubscribed] = useState(false)
  const seenIds = useRef(new Set<string>())
  const sessionStart = useRef(new Date().toISOString())

  const subscribe = useCallback(async () => {
    if (!address || !enabled) return
    try {
      const result = await subscribeDepositAlerts(address)
      setSubscribed(result.subscribed)
      return result
    } catch {
      return null
    }
  }, [address, enabled])

  const poll = useCallback(async () => {
    if (!address || !enabled) return
    try {
      const data = await fetchNotifications(address)
      setSubscribed(data.subscribed)
      setUnreadCount(data.unreadCount)

      setNotifications(data.notifications)

      const fresh = data.notifications.filter(n => !seenIds.current.has(n.id))
      for (const n of fresh) seenIds.current.add(n.id)

      const newToasts = fresh.filter(n => n.createdAt >= sessionStart.current)
      if (newToasts.length > 0) {
        setToasts(prev => [...newToasts, ...prev].slice(0, 5))
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [address, enabled])

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
    void markNotificationsRead(address!, [id]).catch(() => {})
    setUnreadCount(c => Math.max(0, c - 1))
  }, [address])

  const markAllRead = useCallback(async () => {
    if (!address) return
    try {
      await markNotificationsRead(address)
      setUnreadCount(0)
      setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    } catch {
      // ignore
    }
  }, [address])

  useEffect(() => {
    if (!address || !enabled) return
    seenIds.current.clear()
    sessionStart.current = new Date().toISOString()
    setNotifications([])
    setToasts([])
    void subscribe()
    void poll()
    const id = setInterval(() => { void poll() }, POLL_MS)
    return () => clearInterval(id)
  }, [address, enabled, subscribe, poll])

  return {
    notifications,
    toasts,
    unreadCount,
    subscribed,
    dismissToast,
    markAllRead,
    subscribe,
    refresh: poll,
  }
}
