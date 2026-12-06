import { useState, useEffect, type ReactNode } from 'react'
import { NAV_TO_PAGE, type NavKey } from '../lib/nav'
import { useAdmin } from '../hooks/useAdmin'
import BrandLogo from './BrandLogo'

interface SidebarProps {
  nav: NavKey
  onNavigate: (key: NavKey) => void
}

interface Item {
  key: NavKey
  label: string
  icon: ReactNode
}

export default function Sidebar({ nav, onNavigate }: SidebarProps) {
  const { isAdmin } = useAdmin()
  const overview: Item[] = [
    { key: 'home', label: 'Home', icon: <HomeIcon /> },
    { key: 'watchlist', label: 'Watchlist', icon: <StarIcon /> },
    { key: 'portfolio', label: 'Portfolio', icon: <WalletIcon /> },
    { key: 'agent', label: 'Agent', icon: <SparkIcon /> },
    { key: 'activity', label: 'Activity', icon: <ActivityIcon /> },
  ]
  const markets: Item[] = [
    { key: 'stocks', label: 'Stocks', icon: <TrendIcon /> },
    { key: 'crypto', label: 'Crypto', icon: <CoinIcon /> },
    { key: 'etfs', label: 'ETFs', icon: <LayersIcon /> },
    { key: 'indices', label: 'Indices', icon: <ChartIcon /> },
    { key: 'commodities', label: 'Commodities', icon: <DiamondIcon /> },
  ]
  // Admin, the market-status card and the invite card are only shown on the
  // admin dashboard route (and Admin additionally requires an admin email).
  const onAdminDashboard = window.location.pathname === '/admin-dashboard'
  const adminItems: Item[] = onAdminDashboard && isAdmin
    ? [{ key: 'admin', label: 'Admin', icon: <ShieldIcon /> }]
    : []

  return (
    <aside className="hidden lg:flex flex-col w-60 shrink-0 h-screen sticky top-0 border-r border-hairline bg-surface/80 backdrop-blur-xl">
      {/* Logo — same h-14 as TopBar */}
      <div className="h-14 px-5 flex items-center border-b border-hairline shrink-0">
        <button type="button" onClick={() => onNavigate('home')} className="hover:opacity-90 transition-opacity">
          <BrandLogo variant="full" size="lg" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        <Section title="Overview" items={overview} nav={nav} onNavigate={onNavigate} />
        <Section title="Markets" items={markets} nav={nav} onNavigate={onNavigate} />
        {adminItems.length > 0 && (
          <Section title="Admin" items={adminItems} nav={nav} onNavigate={onNavigate} />
        )}
      </nav>

      {/* Bottom cards — only on the admin dashboard route */}
      {onAdminDashboard && (
      <div className="p-3 space-y-3 shrink-0">
        <MarketStatus />
        <div className="relative overflow-hidden rounded-xl p-4 bg-secondary text-white">
          <span className="pointer-events-none absolute -top-8 -right-8 w-24 h-24 rounded-full bg-white/15 blur-2xl" />
          <p className="relative font-semibold text-sm font-display">Invite friends</p>
          <p className="relative text-white/80 text-xs mt-0.5">Earn rewards</p>
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            className="absolute bottom-4 right-4 opacity-90"
            aria-hidden
          >
            <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      )}
    </aside>
  )
}

function Section({ title, items, nav, onNavigate }: { title: string; items: Item[]; nav: NavKey; onNavigate: (k: NavKey) => void }) {
  return (
    <div>
      <p className="px-3 mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">{title}</p>
      <div className="space-y-0.5">
        {items.map(item => {
          const soon = NAV_TO_PAGE[item.key] === null
          const active = nav === item.key
          return (
            <button
              key={item.key}
              type="button"
              disabled={soon}
              onClick={() => !soon && onNavigate(item.key)}
              className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                active
                  ? 'bg-primary-muted text-ink-primary'
                  : soon
                    ? 'text-ink-dim cursor-not-allowed'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
              }`}
            >
              {active && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary" />
              )}
              <span className={active ? 'text-primary' : 'text-ink-muted group-hover:text-ink-secondary'}>{item.icon}</span>
              <span className="flex-1 text-left">{item.label}</span>
              {soon && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-surface-muted text-ink-muted">Soon</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function MarketStatus() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  // US market hours: 9:30–16:00 ET, Mon–Fri. Approximate using UTC-4 (ET).
  const et = new Date(now.getTime() - 4 * 3600_000)
  const day = et.getUTCDay()
  const mins = et.getUTCHours() * 60 + et.getUTCMinutes()
  const open = day >= 1 && day <= 5 && mins >= 570 && mins < 960
  const closeMins = 960
  const remaining = open ? closeMins - mins : 0
  const hh = String(Math.floor(remaining / 60)).padStart(2, '0')
  const mm = String(remaining % 60).padStart(2, '0')
  const ss = String(59 - et.getUTCSeconds()).padStart(2, '0')

  return (
    <div className="rounded-xl p-3 border border-hairline bg-panel-2">
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${open ? 'bg-gain animate-pulse-dot' : 'bg-ink-muted'}`} />
        <span className="text-xs font-medium text-ink-primary">{open ? 'Market is Open' : 'Market Closed'}</span>
      </div>
      <p className="text-[11px] text-ink-muted mt-1 font-mono">
        {open ? `Closes in ${hh}:${mm}:${ss}` : 'Opens 9:30 AM ET'}
      </p>
    </div>
  )
}

/* ── Icons (1.4 stroke, 18px) ─────────────────────────────────────────────── */
const ico = { width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none' } as const
function HomeIcon() { return <svg {...ico}><path d="M3 7.5L9 2.5l6 5V15a1 1 0 0 1-1 1h-3v-4H7v4H4a1 1 0 0 1-1-1V7.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg> }
function StarIcon() { return <svg {...ico}><path d="M9 2.5l1.9 3.9 4.3.6-3.1 3 .7 4.2L9 12.2l-3.8 2 .7-4.2-3.1-3 4.3-.6L9 2.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg> }
function WalletIcon() { return <svg {...ico}><rect x="2.5" y="4.5" width="13" height="9" rx="2" stroke="currentColor" strokeWidth="1.4"/><path d="M12 9h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg> }
function ActivityIcon() { return <svg {...ico}><path d="M2.5 9h2.5l1.5-4 3 8 1.5-4h2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function LayersIcon() { return <svg {...ico}><path d="M9 2.5l6 3-6 3-6-3 6-3z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/><path d="M3 9l6 3 6-3M3 12.5l6 3 6-3" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg> }
function TrendIcon() { return <svg {...ico}><path d="M2.5 12l3.5-3.5 2.5 2.5L14 5.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/><path d="M11 5.5h3v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function ChartIcon() { return <svg {...ico}><path d="M3 13V7M7 13V4M11 13V9M15 13V5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg> }
function DiamondIcon() { return <svg {...ico}><path d="M9 2.5L15.5 9 9 15.5 2.5 9 9 2.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg> }
function CoinIcon() { return <svg {...ico}><circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.4"/><path d="M9 5.5v7M7 7.5h2.5a1.5 1.5 0 0 1 0 3H7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function ShieldIcon() { return <svg {...ico}><path d="M9 2.5l5.5 2v4.5c0 3-2.2 5.5-5.5 6.5C5.7 14.5 3.5 12 3.5 9V4.5L9 2.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg> }
function SparkIcon() { return <svg {...ico}><path d="M9 2.5l1.6 4.1 4.4.4-3.3 2.9.9 4.6L9 12.6 5.4 14.5l.9-4.6L3 7l4.4-.4L9 2.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg> }
