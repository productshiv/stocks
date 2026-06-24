import { useState, useEffect } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import Header from './components/Header'
import DepositModal from './components/DepositModal'
import SetupModal from './components/SetupModal'
import NotificationToasts from './components/NotificationToasts'
import LandingPage from './pages/LandingPage'
import StocksPage from './pages/StocksPage'
import MarketsPage from './pages/MarketsPage'
import WalletPage from './pages/WalletPage'
import { useNotifications } from './hooks/useNotifications'
import type { Page } from './types'

function AppInner() {
  const [page, setPage] = useState<Page>('stocks')
  const [depositOpen, setDepositOpen] = useState(false)
  const [setupActive, setSetupActive] = useState(false)

  const { user, wallets, walletStatus, walletError, createWallet, restoreWallet, setWalletError } = useAuth()

  const isSignedIn = user !== null
  const walletReady = walletStatus === 'ready'
  const walletAddress = wallets[0]?.address

  const {
    notifications,
    toasts,
    unreadCount,
    subscribed,
    dismissToast,
    markAllRead,
    subscribe,
  } = useNotifications(walletAddress, walletReady)

  useEffect(() => {
    if (
      walletStatus === 'needs-create' ||
      walletStatus === 'needs-restore' ||
      walletStatus === 'provisioning' ||
      walletStatus === 'restoring'
    ) {
      setSetupActive(true)
    }
  }, [walletStatus])

  if (!isSignedIn) {
    return <LandingPage />
  }

  return (
    <div className="relative min-h-screen bg-space text-ink-primary">
      <div className="fixed inset-0 pointer-events-none bg-grid" />
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/4 w-[600px] h-[400px] bg-primary/10 rounded-full blur-[120px] animate-glow-pulse" />
        <div className="absolute top-1/3 right-0 w-[500px] h-[400px] bg-secondary/10 rounded-full blur-[120px] animate-glow-pulse" style={{ animationDelay: '1.5s' }} />
      </div>

      <Header
        page={page}
        setPage={setPage}
        onDeposit={() => setDepositOpen(true)}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkAllRead={() => { void markAllRead() }}
      />

      {walletStatus === 'checking' && (
        <div className="relative z-10 bg-primary-muted border-b border-primary/20 px-4 py-2 flex items-center justify-center gap-2">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="text-primary animate-spin">
            <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3"/>
            <path d="M6.5 1A5.5 5.5 0 0 1 12 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
          <span className="text-primary text-caption font-medium">Loading your account…</span>
        </div>
      )}

      <main className="relative z-10">
        {page === 'stocks'  && <StocksPage />}
        {page === 'markets' && <MarketsPage />}
        {page === 'wallet'  && <WalletPage onDeposit={() => setDepositOpen(true)} />}
      </main>

      {setupActive && (
        <SetupModal
          mode={walletStatus === 'needs-restore' || walletStatus === 'restoring' ? 'restore' : 'create'}
          userName={user.name}
          walletStatus={walletStatus}
          error={walletError}
          onSubmit={password => {
            setWalletError('')
            if (walletStatus === 'needs-create' || walletStatus === 'provisioning') {
              void createWallet(password)
            } else {
              void restoreWallet(password)
            }
          }}
          onComplete={() => setSetupActive(false)}
        />
      )}

      {depositOpen && walletReady && (
        <DepositModal
          onClose={() => setDepositOpen(false)}
          trackingEnabled={subscribed}
          onEnableTracking={() => { void subscribe() }}
        />
      )}

      <NotificationToasts toasts={toasts} onDismiss={id => { void dismissToast(id) }} />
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
