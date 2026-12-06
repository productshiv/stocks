// Agent dock — bottom-right quick-access panel. A compact slide-over wrapping the
// shared AgentConsole, with a shortcut to the full Agent page. The console's own
// logic (chat, connect, identity, fleet, hedera) lives in AgentConsole.
import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import AgentConsole from './AgentConsole'
import { BRAND_NAME } from '../lib/brand'

interface AgentDockProps {
  /** Navigate to the dedicated Agent page (closes the dock first). */
  onOpenPage?: () => void
}

export default function AgentDock({ onOpenPage }: AgentDockProps) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)

  if (!user?.sub) return null

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open agent"
          className="group fixed bottom-24 lg:bottom-6 right-5 z-[70] flex items-center gap-2 pl-3 pr-4 py-3 rounded-full bg-primary text-primary-foreground font-semibold text-sm shadow-card-hover hover:brightness-110 transition-all"
        >
          <AgentSpark />
          Agent
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-[75] flex justify-end">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="relative w-full max-w-[440px] h-full bg-surface-card border-l border-hairline flex flex-col shadow-card-hover animate-slide-up">
            <header className="flex items-center justify-between px-4 py-3 border-b border-hairline">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-primary-muted text-primary"><AgentSpark /></span>
                <div>
                  <div className="text-sm font-semibold text-ink-primary">{BRAND_NAME} Agent</div>
                  <div className="text-caption text-ink-muted">Local LLM · MCP · ENS · Hedera</div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {onOpenPage && (
                  <button
                    type="button"
                    onClick={() => { setOpen(false); onOpenPage() }}
                    className="text-caption font-semibold text-primary hover:brightness-110 px-2 py-1 rounded-lg hover:bg-primary-muted transition-colors"
                  >
                    Open full ↗
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-ink-muted hover:text-ink-primary text-lg leading-none px-2">×</button>
              </div>
            </header>

            <AgentConsole active={open} layout="dock" />
          </aside>
        </div>
      )}
    </>
  )
}

function AgentSpark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M8 1.5l1.4 3.6L13 6.5l-3.6 1.4L8 11.5 6.6 7.9 3 6.5l3.6-1.4L8 1.5z" fill="currentColor" />
      <circle cx="12.5" cy="12.5" r="1.4" fill="currentColor" opacity="0.7" />
    </svg>
  )
}
