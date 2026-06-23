import { useState, useRef, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import type { Page } from '../types'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

interface HeaderProps {
  page: Page
  setPage: (p: Page) => void
  onDeposit: () => void
}

export default function Header({ page, setPage, onDeposit }: HeaderProps) {
  const { user, signIn, signOut, loading } = useAuth()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  return (
    <header className="sticky top-0 z-40 border-b border-surface-border/60 bg-bg/90 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 h-14 flex items-center gap-4">

        {/* Logo */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="w-7 h-7 rounded-md bg-accent flex items-center justify-center">
            <span className="text-white text-xs font-black">T</span>
          </div>
          <span className="font-bold text-ink-primary text-sm tracking-tight">Tatum</span>
          <span className="hidden sm:block text-ink-muted text-xs font-medium bg-surface-raised border border-surface-border px-1.5 py-0.5 rounded">
            BETA
          </span>
        </div>

        {/* Nav */}
        <nav className="flex items-center gap-1 ml-2">
          {([
            { id: 'markets' as Page, label: 'Markets' },
            { id: 'wallet' as Page, label: 'Portfolio' },
          ]).map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setPage(id)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                page === id
                  ? 'bg-accent/15 text-accent'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Live indicator */}
        <div className="hidden sm:flex items-center gap-1.5 ml-1">
          <div className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse-dot" />
          <span className="text-ink-muted text-xs">Live</span>
        </div>

        <div className="flex-1" />

        {/* Right side actions */}
        <div className="flex items-center gap-2">

          {/* Deposit button — only when signed in */}
          {user && (
            <button
              onClick={onDeposit}
              className="flex items-center gap-1.5 bg-gain hover:bg-gain/80 text-bg font-semibold text-sm px-4 py-1.5 rounded-lg transition-all"
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M6.5 1v8M6.5 9l-3-3M6.5 9l3-3M1 12h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              Deposit
            </button>
          )}

          {/* Auth */}
          {user ? (
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setDropdownOpen(o => !o)}
                className="flex items-center gap-2 hover:bg-surface-hover px-2 py-1 rounded-lg transition-all"
              >
                {user.picture ? (
                  <img src={user.picture} alt={user.name} className="w-7 h-7 rounded-full" />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-accent/20 border border-accent/30 flex items-center justify-center">
                    <span className="text-accent text-xs font-bold">{user.name[0]}</span>
                  </div>
                )}
                <span className="text-ink-primary text-sm font-medium hidden sm:block max-w-[120px] truncate">
                  {user.name}
                </span>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" className="text-ink-muted">
                  <path d="M2 4l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>

              {dropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-52 bg-surface-card border border-surface-border rounded-xl shadow-2xl overflow-hidden animate-fade-in z-50">
                  <div className="px-4 py-3 border-b border-surface-border">
                    <p className="text-ink-primary text-sm font-medium truncate">{user.name}</p>
                    <p className="text-ink-muted text-xs truncate mt-0.5">{user.email}</p>
                  </div>
                  <button
                    onClick={() => { signOut(); setDropdownOpen(false) }}
                    className="w-full text-left px-4 py-2.5 text-sm text-ink-secondary hover:text-loss hover:bg-loss/5 transition-colors"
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
              className="flex items-center gap-2 bg-surface-card hover:bg-surface-hover border border-surface-border text-ink-primary text-sm font-medium px-3 py-1.5 rounded-lg transition-all disabled:opacity-50"
            >
              <GoogleIcon />
              {!GOOGLE_CLIENT_ID ? 'Demo Sign In' : 'Sign in with Google'}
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
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/>
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/>
      <path fill="#FBBC05" d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z"/>
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.163 6.656 3.58 9 3.58z"/>
    </svg>
  )
}
