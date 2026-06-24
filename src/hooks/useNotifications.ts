import { useState, useEffect, useCallback, useRef } from 'react'
import { fetchNotifications, subscribeDepositAlerts, markNotificationsRead } from '../lib/api'
import { dispatchDepositRefresh } from '../lib/depositEvents'
import type { AppNotification } from '../types'

const POLL_MS = 5_000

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

  const poll = useCallback(async () => {
    if (!evmAddress || !enabled) return
    try {
      const data = await fetchNotifications(evmAddress, solanaAddress || undefined)
      setSubscribed(data.subscribed)
      setUnreadCount(data.unreadCount)
      setNotifications(data.notifications)

      const fresh = data.notifications.filter(n => !seenIds.current.has(n.id))
      for (const n of fresh) seenIds.current.add(n.id)

      const newToasts = fresh.filter(n => n.createdAt >= sessionStart.current)
      if (newToasts.length > 0) {
        setToasts(prev => [...newToasts, ...prev].slice(0, 5))
        if (newToasts.some(n => n.kind === 'deposit')) {
          dispatchDepositRefresh()
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [evmAddress, solanaAddress, enabled])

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
    void poll()
    const id = setInterval(() => { void poll() }, POLL_MS)
    return () => clearInterval(id)
  }, [evmAddress, solanaAddress, enabled, subscribe, poll])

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
