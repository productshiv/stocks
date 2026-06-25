import { useEffect } from 'react'
import type { AppNotification } from '../types'

interface NotificationToastsProps {
  toasts: AppNotification[]
  onDismiss: (id: string) => void
}

const AUTO_DISMISS_MS = 10_000

function kindStyles(kind: AppNotification['kind']) {
  switch (kind) {
    case 'deposit':
      return { icon: '↓', bg: 'bg-gain-muted', border: 'border-gain/25', accent: 'text-gain' }
    case 'withdrawal':
      return { icon: '↑', bg: 'bg-warning-muted', border: 'border-warning/25', accent: 'text-warning' }
    default:
      return { icon: '•', bg: 'bg-primary-muted', border: 'border-primary/25', accent: 'text-primary' }
  }
}

function ToastCard({
  n, index, onDismiss,
}: {
  n: AppNotification
  index: number
  onDismiss: (id: string) => void
}) {
  const style = kindStyles(n.kind)

  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(n.id), AUTO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [n.id, onDismiss])

  return (
    <div
      className={`pointer-events-auto ${style.bg} ${style.border} border rounded-xl shadow-card-hover p-4 animate-slide-up flex gap-3 backdrop-blur-xl`}
      style={{ animationDelay: `${index * 50}ms` }}
      role="status"
    >
      <div className={`w-9 h-9 rounded-lg bg-surface-raised border ${style.border} flex items-center justify-center flex-shrink-0 ${style.accent} font-semibold text-sm`}>
        {style.icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-ink-primary text-sm font-semibold">{n.title}</p>
        <p className="text-ink-secondary text-caption mt-0.5">{n.message}</p>
        {n.txId && (
          <p className="text-ink-muted text-caption font-mono mt-1 truncate">
            {n.txId.slice(0, 10)}…{n.txId.slice(-6)}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(n.id)}
        className="text-ink-muted hover:text-ink-primary flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-md hover:bg-panel-2"
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  )
}

export default function NotificationToasts({ toasts, onDismiss }: NotificationToastsProps) {
  if (toasts.length === 0) return null

  return (
    <div className="fixed top-16 left-4 lg:left-[calc(15rem+1rem)] z-[100] flex flex-col gap-2 w-[min(100%,22rem)] pointer-events-none">
      {toasts.map((n, i) => (
        <ToastCard key={n.id} n={n} index={i} onDismiss={onDismiss} />
      ))}
    </div>
  )
}

interface NotificationBellProps {
  unreadCount: number
  onClick: () => void
}

export function NotificationBell({ unreadCount, onClick }: NotificationBellProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-surface-hover transition-colors text-ink-secondary"
      aria-label="Notifications"
    >
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path d="M9 2a4.5 4.5 0 0 0-4.5 4.5v2.1L3.5 11h11l-1-2.4V6.5A4.5 4.5 0 0 0 9 2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
        <path d="M7.5 13.5a1.5 1.5 0 0 0 3 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
      </svg>
      {unreadCount > 0 && (
        <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-loss text-white text-[10px] font-semibold flex items-center justify-center shadow-glow-loss">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  )
}

interface NotificationPanelProps {
  notifications: AppNotification[]
  onClose: () => void
  onMarkAllRead: () => void
}

export function NotificationPanel({ notifications, onClose, onMarkAllRead }: NotificationPanelProps) {
  return (
    <div className="absolute right-0 top-full mt-2 w-80 bg-surface-card border border-hairline rounded-xl shadow-card-hover overflow-hidden animate-fade-in z-50 backdrop-blur-xl">
      <div className="flex items-center justify-between px-4 py-3 border-b border-hairline">
        <p className="text-ink-primary text-sm font-semibold">Notifications</p>
        <div className="flex items-center gap-2">
          {notifications.some(n => !n.read) && (
            <button type="button" onClick={onMarkAllRead} className="text-caption text-primary hover:underline">
              Mark all read
            </button>
          )}
          <button type="button" onClick={onClose} className="text-ink-muted hover:text-ink-primary text-sm">✕</button>
        </div>
      </div>
      <div className="max-h-80 overflow-y-auto divide-y divide-surface-border">
        {notifications.length === 0 ? (
          <p className="px-4 py-8 text-center text-ink-muted text-caption">No activity yet</p>
        ) : (
          notifications.map(n => {
            const style = kindStyles(n.kind)
            return (
              <div key={n.id} className={`px-4 py-3 ${n.read ? 'opacity-70' : ''}`}>
                <div className="flex gap-2">
                  <span className={`${style.accent} text-sm font-semibold`}>{style.icon}</span>
                  <div className="min-w-0">
                    <p className="text-ink-primary text-sm font-medium">{n.title}</p>
                    <p className="text-ink-secondary text-caption">{n.message}</p>
                    <p className="text-ink-muted text-caption mt-1">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
