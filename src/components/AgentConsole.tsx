// Compact tabbed console for the bottom-right dock. The dedicated Agent page uses
// the same panels in a roomier chat-left / sections-right layout (see AgentPage).
// All panels stay mounted (hidden when inactive) so chat history survives a tab
// switch and each panel keeps its state.
import { useState } from 'react'
import ChatPanel from './agent/ChatPanel'
import ConnectPanel from './agent/ConnectPanel'
import IdentityPanel from './agent/IdentityPanel'
import FleetPanel from './agent/FleetPanel'
import HederaPanel from './agent/HederaPanel'

export type AgentTab = 'chat' | 'connect' | 'identity' | 'fleet' | 'hedera'

const TABS: { key: AgentTab; label: string }[] = [
  { key: 'chat', label: 'Chat' },
  { key: 'connect', label: 'Connect' },
  { key: 'identity', label: 'Identity' },
  { key: 'fleet', label: 'Fleet' },
  { key: 'hedera', label: 'Hedera' },
]

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
        active ? 'bg-primary-muted text-primary' : 'text-ink-muted hover:text-ink-primary'
      }`}
    >
      {children}
    </button>
  )
}

export default function AgentConsole() {
  const [tab, setTab] = useState<AgentTab>('chat')
  const show = (t: AgentTab) => (tab === t ? '' : 'hidden')

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <nav className="flex items-center gap-1 px-3 py-2 border-b border-hairline overflow-x-auto">
        {TABS.map(t => (
          <Pill key={t.key} active={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</Pill>
        ))}
      </nav>

      <div className={`flex-1 flex flex-col min-h-0 ${show('chat')}`}><ChatPanel /></div>
      <div className={`flex-1 overflow-y-auto p-4 ${show('connect')}`}><ConnectPanel /></div>
      <div className={`flex-1 overflow-y-auto p-4 ${show('identity')}`}><IdentityPanel /></div>
      <div className={`flex-1 overflow-y-auto p-4 ${show('fleet')}`}><FleetPanel /></div>
      <div className={`flex-1 overflow-y-auto p-4 ${show('hedera')}`}><HederaPanel /></div>
    </div>
  )
}
