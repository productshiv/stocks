import type { ReactNode } from 'react'
import { NAV_TO_PAGE, marketCategoryForNav, type NavKey } from '../lib/nav'

interface BottomNavProps {
  nav: NavKey
  onNavigate: (key: NavKey) => void
  onDeposit: () => void
  showDeposit: boolean
}

interface Tab {
  key: NavKey
  label: string
  icon: ReactNode
  /** Also mark active when the current nav is one of these. */
  activeFor?: NavKey[]
}

/**
 * Mobile bottom navigation (hidden on lg+ where the sidebar takes over).
 * Standard 5-slot layout with a prominent center "Add Money" action.
 */
export default function BottomNav({ nav, onNavigate, onDeposit, showDeposit }: BottomNavProps) {
  const marketsActive = ['stocks', 'crypto', 'etfs', 'indices', 'commodities'] as NavKey[]
  const tabs: Tab[] = [
    { key: 'home', label: 'Home', icon: <HomeIcon /> },
    { key: 'stocks', label: 'Markets', icon: <TrendIcon />, activeFor: marketsActive },
    { key: 'watchlist', label: 'Watchlist', icon: <StarIcon /> },
    { key: 'portfolio', label: 'Portfolio', icon: <WalletIcon /> },
  ]

  return (
    <nav
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-hairline bg-panel/95 backdrop-blur-2xl"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex items-stretch justify-around px-1">
        {tabs.slice(0, 2).map(tab => (
          <TabButton key={tab.key} tab={tab} nav={nav} onNavigate={onNavigate} />
        ))}

        {showDeposit ? (
          <button
            type="button"
            onClick={onDeposit}
            className="flex flex-col items-center justify-center gap-0.5 flex-1 min-w-0 py-1.5"
            aria-label="Add money"
          >
            <span className="flex items-center justify-center w-11 h-11 -mt-4 rounded-full bg-neon-cyan text-[#04121A] shadow-glow">
              <PlusIcon />
            </span>
            <span className="text-[10px] font-medium text-ink-muted leading-none">Add</span>
          </button>
        ) : (
          <div className="flex-1" />
        )}

        {tabs.slice(2).map(tab => (
          <TabButton key={tab.key} tab={tab} nav={nav} onNavigate={onNavigate} />
        ))}
      </div>
    </nav>
  )
}

function TabButton({ tab, nav, onNavigate }: { tab: Tab; nav: NavKey; onNavigate: (k: NavKey) => void }) {
  const soon = NAV_TO_PAGE[tab.key] === null
  const active = nav === tab.key
    || (tab.activeFor?.includes(nav) ?? false)
    // Markets tab: highlight while browsing any market category.
    || (tab.key === 'stocks' && marketCategoryForNav(nav) !== 'all' && NAV_TO_PAGE[nav] === 'markets')

  return (
    <button
      type="button"
      disabled={soon}
      onClick={() => !soon && onNavigate(tab.key)}
      className={`flex flex-col items-center justify-center gap-1 flex-1 min-w-0 py-2 transition-colors ${
        active ? 'text-primary' : soon ? 'text-ink-dim' : 'text-ink-muted'
      }`}
    >
      <span>{tab.icon}</span>
      <span className="text-[10px] font-medium leading-none truncate max-w-full">{tab.label}</span>
    </button>
  )
}

/* ── Icons (1.5 stroke, 20px) ─────────────────────────────────────────────── */
const ico = { width: 20, height: 20, viewBox: '0 0 18 18', fill: 'none' } as const
function HomeIcon() { return <svg {...ico}><path d="M3 7.5L9 2.5l6 5V15a1 1 0 0 1-1 1h-3v-4H7v4H4a1 1 0 0 1-1-1V7.5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg> }
function StarIcon() { return <svg {...ico}><path d="M9 2.5l1.9 3.9 4.3.6-3.1 3 .7 4.2L9 12.2l-3.8 2 .7-4.2-3.1-3 4.3-.6L9 2.5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg> }
function WalletIcon() { return <svg {...ico}><rect x="2.5" y="4.5" width="13" height="9" rx="2" stroke="currentColor" strokeWidth="1.5"/><path d="M12 9h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg> }
function TrendIcon() { return <svg {...ico}><path d="M2.5 12l3.5-3.5 2.5 2.5L14 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><path d="M11 5.5h3v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function PlusIcon() { return <svg width="20" height="20" viewBox="0 0 18 18" fill="none"><path d="M9 3.5v11M3.5 9h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg> }
