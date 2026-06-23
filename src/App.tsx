import { useState } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import Header from './components/Header'
import DepositModal from './components/DepositModal'
import PasswordModal from './components/PasswordModal'
import LandingPage from './pages/LandingPage'
import MarketsPage from './pages/MarketsPage'
import WalletPage from './pages/WalletPage'
import type { Page } from './types'

function AppInner() {
  const [page, setPage] = useState<Page>('markets')
  const [depositOpen, setDepositOpen] = useState(false)

  const { user, walletStatus, walletError, createWallet, restoreWallet, setWalletError } = useAuth()

  // ── Auth gate ─────────────────────────────────────────────────────────────
  const isSignedIn = user !== null
  const walletReady = walletStatus === 'ready'

  // Show landing page until the user is signed in
  if (!isSignedIn) {
    return <LandingPage />
  }

  const showPasswordModal =
    walletStatus === 'needs-create'  ||
    walletStatus === 'needs-restore' ||
    walletStatus === 'provisioning'  ||
    walletStatus === 'restoring'

  return (
    <div className="min-h-screen bg-bg text-ink-primary">
      {/* Global background glow */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-accent/6 rounded-full blur-[120px] opacity-50" />
      </div>

      <Header page={page} setPage={setPage} onDeposit={() => setDepositOpen(true)} />

      {/* Checking banner */}
      {walletStatus === 'checking' && (
        <div className="relative z-10 bg-accent/8 border-b border-accent/15 px-4 py-2 flex items-center justify-center gap-2">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="text-accent animate-spin">
            <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3"/>
            <path d="M6.5 1A5.5 5.5 0 0 1 12 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
          <span className="text-accent text-xs font-medium">Checking for wallet backup…</span>
        </div>
      )}

      <main className="relative z-10">
        {page === 'markets' && <MarketsPage />}
        {page === 'wallet'  && <WalletPage onDeposit={() => setDepositOpen(true)} />}
      </main>

      {/* Password modal — shown until wallet is created/restored */}
      {showPasswordModal && (
        <PasswordModal
          mode={walletStatus === 'needs-create' || walletStatus === 'provisioning' ? 'create' : 'restore'}
          userName={user.name}
          error={walletError}
          loading={walletStatus === 'provisioning' || walletStatus === 'restoring'}
          onSubmit={password => {
            setWalletError('')
            if (walletStatus === 'needs-create' || walletStatus === 'provisioning') {
              void createWallet(password)
            } else {
              void restoreWallet(password)
            }
          }}
        />
      )}

      {/* Deposit modal — only when wallet is ready */}
      {depositOpen && walletReady && (
        <DepositModal onClose={() => setDepositOpen(false)} />
      )}
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  )
}
