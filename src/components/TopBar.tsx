import { useState, useRef, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useUI } from '../contexts/UIContext'
import { pageForNav, type NavKey } from '../lib/nav'
import type { AppNotification } from '../types'
import { NotificationBell, NotificationPanel } from './NotificationToasts'
import ThemeToggle from './ThemeToggle'

interface TopBarProps {
  nav: NavKey
  onNavigate: (key: NavKey) => void
  onDeposit: () => void
  notifications?: AppNotification[]
  unreadCount?: number
  onMarkAllRead?: () => void
}

const TOP_LINKS: { key: NavKey; label: string }[] = [
  { key: 'crypto', label: 'Markets' },
  { key: 'watchlist', label: 'Watchlist' },
  { key: 'portfolio', label: 'Portfolio' },
]

export default function TopBar({
  nav, onNavigate, onDeposit,
  notifications = [], unreadCount = 0, onMarkAllRead,
}: TopBarProps) {
  const { user, signIn, signOut, loading } = useAuth()
  const { search, setSearch } = useUI()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)

  const currentPage = pageForNav(nav)

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setDropdownOpen(false)
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-panel backdrop-blur-2xl">
      <div className="px-4 h-14 flex items-center gap-4">
        {/* Mobile logo (sidebar hidden on small screens) */}
        <div className="flex lg:hidden items-center gap-2.5 flex-shrink-0">
          <div className="w-8 h-8 rounded-lg bg-neon-cyan flex items-center justify-center shadow-glow">
            <span className="text-[#04121A] text-sm font-bold font-display">T</span>
          </div>
        </div>

        {/* Top nav */}
        <nav className="flex items-center gap-1">
          {TOP_LINKS.map(({ key, label }) => {
            const active = pageForNav(key) === currentPage
            return (
              <button
                key={key}
                onClick={() => onNavigate(key)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                  active
                    ? 'bg-primary-muted text-primary border border-primary/30'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover border border-transparent'
                }`}
              >
                {label}
              </button>
            )
          })}
          <div className="hidden sm:flex items-center gap-1.5 ml-2">
            <div className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse-dot shadow-glow-gain" />
            <span className="text-ink-muted text-caption">Live</span>
          </div>
        </nav>

        {/* Centered search */}
        <div className="flex-1 flex justify-center px-2">
          <div className="relative w-full max-w-md hidden sm:block">
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none">
              <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" />
              <path d="M9.5 9.5L12 12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
            <input
              type="text"
              placeholder="Search stocks, ETFs, markets…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-surface-raised/70 border border-hairline rounded-full pl-9 pr-4 py-2 text-sm text-ink-primary placeholder-ink-muted focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15 transition-colors"
            />
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {user && (
            <button
              onClick={onDeposit}
              className="hidden sm:flex items-center gap-1.5 bg-neon-cyan text-[#04121A] font-semibold text-sm px-4 py-2 rounded-xl transition-all shadow-glow hover:brightness-110"
            >
              Add Money
            </button>
          )}

          <ThemeToggle />

          {user && (
            <div className="relative" ref={notifRef}>
              <NotificationBell unreadCount={unreadCount} onClick={() => setNotifOpen(o => !o)} />
              {notifOpen && (
                <NotificationPanel
                  notifications={notifications}
                  onClose={() => setNotifOpen(false)}
                  onMarkAllRead={() => { onMarkAllRead?.(); setNotifOpen(false) }}
                />
              )}
            </div>
          )}

          {user ? (
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setDropdownOpen(o => !o)}
                className="flex items-center gap-2 hover:bg-surface-hover px-2 py-1 rounded-lg transition-all"
              >
                {user.picture ? (
                  <img src={user.picture} alt={user.name} className="w-8 h-8 rounded-full ring-2 ring-primary/30" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-primary-muted border border-primary/20 flex items-center justify-center">
                    <span className="text-primary text-xs font-semibold">{user.name[0]}</span>
                  </div>
                )}
                <span className="text-ink-primary text-sm font-medium hidden sm:block max-w-[120px] truncate">{user.name}</span>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" className="text-ink-muted">
                  <path d="M2 4l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              {dropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-52 bg-surface-card border border-hairline rounded-xl shadow-card-hover overflow-hidden animate-fade-in z-50 backdrop-blur-xl">
                  <div className="px-4 py-3 border-b border-hairline">
                    <p className="text-ink-primary text-sm font-medium truncate">{user.name}</p>
                    <p className="text-ink-muted text-caption truncate mt-0.5">{user.email}</p>
                  </div>
                  <button
                    onClick={() => { signOut(); setDropdownOpen(false) }}
                    className="w-full text-left px-4 py-2.5 text-sm text-ink-secondary hover:text-loss hover:bg-loss-muted transition-colors"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={signIn}
              disabled={loading}
              className="flex items-center gap-2 bg-surface-card hover:bg-surface-hover border border-hairline text-ink-primary text-sm font-medium px-3 py-2 rounded-xl transition-all disabled:opacity-50"
            >
              <GoogleIcon />
              <span className="hidden sm:inline">Sign in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

function GoogleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.163 6.656 3.58 9 3.58z" />
    </svg>
  )
}
