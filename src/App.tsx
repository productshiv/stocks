import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { UIProvider } from './contexts/UIContext'
import { ConfigProvider } from './contexts/ConfigContext'
import { WatchlistProvider } from './contexts/WatchlistContext'
import Sidebar from './components/Sidebar'
import BottomNav from './components/BottomNav'
import TopBar from './components/TopBar'
import NotificationToasts from './components/NotificationToasts'
import LandingPage from './pages/LandingPage'
import MarketsPage from './pages/MarketsPage'
import { useNotifications } from './hooks/useNotifications'
import { useUI } from './contexts/UIContext'
import { pageForNav, NAV_TO_PAGE, type NavKey } from './lib/nav'
import { getEvmAddress, getSolanaAddress } from './lib/wallets'
import { LEGACY_DEPOSIT_SOURCE_CHAINS } from './lib/chains'
import { useDepositActions } from './hooks/useDepositActions'
import { useAutoBridge, dismissAutoBridge } from './hooks/useAutoBridge'
import { dispatchDepositRefresh, dispatchBridgeProgressRefresh } from './lib/depositEvents'
import type { DepositAction } from './types'

const WatchlistPage = lazy(() => import('./pages/WatchlistPage'))
const WalletPage = lazy(() => import('./pages/WalletPage'))
const StockDetailPage = lazy(() => import('./pages/StockDetailPage'))
const AdminVaultPage = lazy(() => import('./pages/AdminVaultPage'))
const ActivityPage = lazy(() => import('./pages/ActivityPage'))
const DepositModal = lazy(() => import('./components/DepositModal'))
const SetupModal = lazy(() => import('./components/SetupModal'))
const BridgeModal = lazy(() => import('./components/BridgeModal'))

function PageFallback() {
  return (
    <div className="flex items-center justify-center min-h-[40vh] text-ink-muted text-sm">
      Loading…
    </div>
  )
}

function bridgeDismissKey(actionId: number): string {
  return `bridge-dismissed-${actionId}`
}

function isBridgeDismissed(actionId: number): boolean {
  return sessionStorage.getItem(bridgeDismissKey(actionId)) === '1'
}

function AppInner() {
  const [nav, setNav] = useState<NavKey>(() => (
    window.location.hash === '#admin' ? 'admin' : 'home'
  ))
  const [depositOpen, setDepositOpen] = useState(false)
  const [setupActive, setSetupActive] = useState(false)
  const [bridgeAction, setBridgeAction] = useState<DepositAction | null>(null)

  const { user, wallets, walletStatus, walletError, staleWalletActive, signIn, createWallet, restoreWallet, deferWalletUpgrade, setWalletError } = useAuth()

  const isSignedIn = user !== null
  const walletReady = walletStatus === 'ready'
  const evmAddress = getEvmAddress(wallets)
  const solanaAddress = getSolanaAddress(wallets)
  const page = pageForNav(nav)
  const { selectedStock, goBack } = useUI()

  const handleNavigate = useCallback((key: NavKey) => {
    if (NAV_TO_PAGE[key] === null) return
    goBack()
    setNav(key)
  }, [goBack])

  const {
    notifications,
    toasts,
    unreadCount,
    subscribed,
    dismissToast,
    markAllRead,
    subscribe,
  } = useNotifications(evmAddress, solanaAddress, walletReady)

  const { actions: pendingDeposits, refresh: refreshDeposits } = useDepositActions(evmAddress)

  const {
    candidate: autoBridgeCandidate,
    changedAt: autoBridgeChangedAt,
    clear: clearAutoBridge,
  } = useAutoBridge(evmAddress ?? undefined, walletReady)

  const bridgeableDeposits = pendingDeposits.filter(
    a => !LEGACY_DEPOSIT_SOURCE_CHAINS.has(a.sourceChain)
      && a.status !== 'completed'
      && a.status !== 'bridging',
  )

  useEffect(() => {
    if (!walletReady || bridgeAction) return
    const next = bridgeableDeposits.find(a => !isBridgeDismissed(a.id))
    if (next) {
      setBridgeAction(next)
      return
    }
    // No pending deposit to bridge — offer to move funds off the previous active chain.
    if (autoBridgeCandidate) setBridgeAction(autoBridgeCandidate)
  }, [bridgeableDeposits, walletReady, bridgeAction, autoBridgeCandidate])

  function closeBridgeModal(dismissed: boolean) {
    if (bridgeAction && dismissed) {
      sessionStorage.setItem(bridgeDismissKey(bridgeAction.id), '1')
      // Auto-bridge prompts use id 0 — remember dismissal per chain-change event.
      if (bridgeAction.id === 0) {
        dismissAutoBridge(autoBridgeChangedAt, bridgeAction.sourceChain)
        clearAutoBridge()
      }
    }
    setBridgeAction(null)
  }

  const completeSetup = useCallback(() => {
    setSetupActive(false)
  }, [])

  useEffect(() => {
    if (window.location.hash === '#admin') {
      setNav('admin')
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  useEffect(() => {
    if (
      walletStatus === 'needs-create' ||
      walletStatus === 'needs-recreate' ||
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

      <div className="relative z-10 flex">
        <Sidebar nav={nav} onNavigate={handleNavigate} />

        <div className="flex-1 min-w-0 flex flex-col">
          <TopBar
            onDeposit={() => setDepositOpen(true)}
            onNavigate={handleNavigate}
            nav={nav}
            notifications={notifications}
            unreadCount={unreadCount}
            onMarkAllRead={() => { void markAllRead() }}
          />

          {walletStatus === 'checking' && (
            <div className="bg-primary-muted border-b border-primary/20 px-4 py-2 flex items-center justify-center gap-2">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="text-primary animate-spin">
                <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3"/>
                <path d="M6.5 1A5.5 5.5 0 0 1 12 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              <span className="text-primary text-caption font-medium">Loading your account…</span>
            </div>
          )}

          {walletReady && staleWalletActive && (
            <div className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2.5 flex flex-col sm:flex-row items-center justify-center gap-2 text-center">
              <span className="text-amber-600 dark:text-amber-400 text-caption font-medium">
                This device is on an older wallet. Your account was upgraded elsewhere — reconnect to load your current wallet.
              </span>
              <button
                type="button"
                onClick={() => signIn()}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-500 text-[#1a1200] hover:brightness-110 transition-all shrink-0"
              >
                Reconnect
              </button>
            </div>
          )}

          <main className="pb-20 lg:pb-0">
            <Suspense fallback={<PageFallback />}>
              {selectedStock ? (
                <StockDetailPage stock={selectedStock} />
              ) : (
                <>
                  {page === 'markets'   && <MarketsPage nav={nav} />}
                  {page === 'watchlist' && <WatchlistPage onBrowseMarkets={() => handleNavigate('home')} />}
                  {page === 'wallet'    && (
                    <WalletPage
                      onDeposit={() => setDepositOpen(true)}
                      pendingDeposits={bridgeableDeposits.filter(a => isBridgeDismissed(a.id) || a.status === 'failed')}
                      onBridge={setBridgeAction}
                    />
                  )}
                  {page === 'activity'  && <ActivityPage />}
                  {page === 'admin'     && <AdminVaultPage />}
                </>
              )}
            </Suspense>
          </main>
        </div>
      </div>

      {setupActive && (
        <Suspense fallback={null}>
          <SetupModal
            mode={
              walletStatus === 'needs-restore' || walletStatus === 'restoring'
                ? 'restore'
                : walletStatus === 'needs-recreate'
                  ? 'recreate'
                  : 'create'
            }
            userName={user.name}
            walletStatus={walletStatus}
            error={walletError}
            onSubmit={password => {
              setWalletError('')
              if (
                walletStatus === 'needs-create'
                || walletStatus === 'needs-recreate'
                || walletStatus === 'provisioning'
              ) {
                void createWallet(password)
              } else {
                void restoreWallet(password)
              }
            }}
            onComplete={completeSetup}
            onDeferUpgrade={walletStatus === 'needs-recreate' ? () => {
              deferWalletUpgrade()
              completeSetup()
            } : undefined}
          />
        </Suspense>
      )}

      {depositOpen && walletReady && (
        <Suspense fallback={null}>
          <DepositModal
            onClose={() => setDepositOpen(false)}
            trackingEnabled={subscribed}
            onEnableTracking={() => { void subscribe() }}
          />
        </Suspense>
      )}

      {bridgeAction && (
        <Suspense fallback={null}>
          <BridgeModal
            action={bridgeAction}
            onClose={() => closeBridgeModal(true)}
            onSuccess={() => {
              sessionStorage.removeItem(bridgeDismissKey(bridgeAction.id))
              if (bridgeAction.id === 0) {
                dismissAutoBridge(autoBridgeChangedAt, bridgeAction.sourceChain)
                clearAutoBridge()
              }
              void refreshDeposits()
              dispatchDepositRefresh()
              dispatchBridgeProgressRefresh()
              closeBridgeModal(false)
            }}
          />
        </Suspense>
      )}

      <BottomNav
        nav={nav}
        onNavigate={handleNavigate}
        onDeposit={() => setDepositOpen(true)}
        showDeposit={walletReady}
      />

      <NotificationToasts toasts={toasts} onDismiss={id => { void dismissToast(id) }} />
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <UIProvider>
        <ConfigProvider>
          <AuthProvider>
            <WatchlistProvider>
              <AppInner />
            </WatchlistProvider>
          </AuthProvider>
        </ConfigProvider>
      </UIProvider>
    </ThemeProvider>
  )
}
