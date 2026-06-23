import { useAuth } from '../contexts/AuthContext'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

const PREVIEW_TICKERS = [
  { symbol: 'NVDAx', name: 'NVIDIA', price: '$143.82', change: '+2.14%', pos: true },
  { symbol: 'AAPLx', name: 'Apple',  price: '$213.55', change: '+0.87%', pos: true },
  { symbol: 'TSLAx', name: 'Tesla',  price: '$248.90', change: '-1.23%', pos: false },
  { symbol: 'SPYx',  name: 'S&P 500',price: '$563.40', change: '+0.43%', pos: true },
  { symbol: 'ETH',   name: 'Ethereum',price: '$2,481', change: '+3.62%', pos: true },
  { symbol: 'WBTC',  name: 'Bitcoin', price: '$67,240', change: '-0.91%', pos: false },
]

const FEATURES = [
  {
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <rect x="2" y="2" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4"/>
        <rect x="11" y="2" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4"/>
        <rect x="2" y="11" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4"/>
        <path d="M14.5 11v6M11.5 14h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
      </svg>
    ),
    title: 'Tokenized Equities',
    desc: 'Trade Apple, NVIDIA, Tesla and 60+ US stocks on-chain via xStocks — 1:1 backed, EU-compliant.',
  },
  {
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path d="M10 2L3 6v5c0 4.4 3 8.5 7 9.5 4-1 7-5.1 7-9.5V6L10 2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
        <path d="M7 10l2 2 4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
    title: 'MPC Wallet',
    desc: 'Your wallet is provisioned instantly via Tatum. Signing keys are encrypted and backed up to Google Drive.',
  },
  {
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.4"/>
        <path d="M10 6v4l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
    title: '24/7 Markets',
    desc: 'Crypto-native markets never sleep. Trade tokenized stocks and DeFi assets at any time.',
  },
]

export default function LandingPage() {
  const { signIn, loading } = useAuth()

  return (
    <div className="min-h-screen bg-bg flex flex-col overflow-hidden">
      {/* Background decoration */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[900px] h-[600px] bg-accent/8 rounded-full blur-[120px] opacity-60" />
        <div className="absolute top-1/3 right-0 w-[400px] h-[400px] bg-cyan/5 rounded-full blur-[100px]" />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{ backgroundImage: 'linear-gradient(rgba(59,130,246,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(59,130,246,0.5) 1px, transparent 1px)', backgroundSize: '60px 60px' }}
        />
      </div>

      {/* Header */}
      <header className="relative z-10 border-b border-surface-border/50 bg-bg/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-accent flex items-center justify-center shadow-glow-sm">
              <span className="text-white text-xs font-black">T</span>
            </div>
            <span className="font-bold text-ink-primary text-sm tracking-tight">Tatum</span>
            <span className="text-ink-muted text-xs font-medium bg-surface-card border border-surface-border px-1.5 py-0.5 rounded ml-1">BETA</span>
          </div>
          <button
            onClick={signIn}
            disabled={loading}
            className="flex items-center gap-2 bg-surface-card hover:bg-surface-hover border border-surface-border text-ink-primary text-sm font-medium px-3 py-1.5 rounded-xl transition-all disabled:opacity-50"
          >
            <GoogleIcon />
            {!GOOGLE_CLIENT_ID ? 'Demo Sign In' : 'Sign in'}
          </button>
        </div>
      </header>

      {/* Hero */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-20 text-center">
        <div className="inline-flex items-center gap-2 bg-accent/10 border border-accent/20 text-accent text-xs font-medium px-3 py-1.5 rounded-full mb-8">
          <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse-dot" />
          Live Markets · Powered by Tatum × xStocks
        </div>

        <h1 className="text-5xl sm:text-6xl font-bold text-ink-primary leading-tight max-w-3xl mb-6">
          Jump Start Your
          <span className="block bg-gradient-to-r from-accent via-cyan to-gain bg-clip-text text-transparent">
            Crypto Portfolio
          </span>
        </h1>

        <p className="text-ink-secondary text-lg max-w-xl mb-10 leading-relaxed">
          Trade tokenized US equities and DeFi assets. Your MPC wallet is provisioned instantly — no seed phrases, encrypted and backed up to Google Drive.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-4">
          <button
            onClick={signIn}
            disabled={loading}
            className="flex items-center gap-3 bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-bold px-8 py-4 rounded-2xl transition-all shadow-glow-md text-base"
          >
            {loading ? (
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="animate-spin">
                <circle cx="9" cy="9" r="7" stroke="white" strokeWidth="2" strokeOpacity="0.3"/>
                <path d="M9 2a7 7 0 0 1 7 7" stroke="white" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            ) : (
              <GoogleIcon size={18} />
            )}
            {!GOOGLE_CLIENT_ID ? 'Demo Sign In — Get Started' : 'Sign in with Google'}
          </button>

          {!GOOGLE_CLIENT_ID && (
            <p className="text-ink-muted text-xs">
              No Google Client ID set — running in demo mode.{' '}
              <a href="https://console.cloud.google.com" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                Configure ↗
              </a>
            </p>
          )}
        </div>

        {/* Feature pills */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-20 max-w-3xl w-full text-left">
          {FEATURES.map(f => (
            <div key={f.title} className="card p-5 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                {f.icon}
              </div>
              <div>
                <p className="text-ink-primary font-semibold text-sm">{f.title}</p>
                <p className="text-ink-secondary text-xs mt-1 leading-relaxed">{f.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Live ticker preview (blurred/dimmed — teaser) */}
        <div className="mt-20 w-full max-w-3xl">
          <p className="text-ink-muted text-xs uppercase tracking-widest mb-4">Sign in to access live markets</p>
          <div className="card overflow-hidden relative">
            {/* Blur overlay */}
            <div className="absolute inset-0 bg-bg/60 backdrop-blur-[3px] z-10 flex items-center justify-center">
              <button
                onClick={signIn}
                className="flex items-center gap-2 bg-accent hover:bg-accent-hover text-white font-semibold px-5 py-2.5 rounded-xl transition-all shadow-glow-sm text-sm"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <rect x="3" y="6" width="8" height="7" rx="1" stroke="currentColor" strokeWidth="1.2"/>
                  <path d="M5 6V4a2 2 0 0 1 4 0v2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
                </svg>
                Unlock Markets
              </button>
            </div>

            {/* Header row */}
            <div className="grid grid-cols-[2fr_1fr_1fr_80px] px-5 py-2.5 border-b border-surface-border bg-surface-raised/50">
              {['Asset', 'Price', '24h', 'Trade'].map(h => (
                <span key={h} className="text-ink-muted text-xs font-medium uppercase tracking-wider last:text-right">{h}</span>
              ))}
            </div>

            {PREVIEW_TICKERS.map(t => (
              <div key={t.symbol} className="grid grid-cols-[2fr_1fr_1fr_80px] items-center px-5 py-3 border-b border-surface-border/50 last:border-0">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-surface-raised border border-surface-border flex items-center justify-center text-xs font-bold text-ink-secondary">
                    {t.symbol.slice(0, 2)}
                  </div>
                  <div>
                    <p className="text-ink-primary text-sm font-semibold">{t.symbol}</p>
                    <p className="text-ink-muted text-xs">{t.name}</p>
                  </div>
                </div>
                <p className="text-ink-primary text-sm font-mono font-medium">{t.price}</p>
                <p className={`text-sm font-mono font-medium ${t.pos ? 'text-gain' : 'text-loss'}`}>{t.change}</p>
                <div className="flex gap-1.5 justify-end">
                  <span className="text-xs bg-gain/10 text-gain border border-gain/20 px-2 py-0.5 rounded font-semibold">Buy</span>
                  <span className="text-xs bg-loss/10 text-loss border border-loss/20 px-2 py-0.5 rounded font-semibold">Sell</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-surface-border/50 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between text-ink-muted text-xs">
          <span>Tatum Stocks · Powered by Tatum API × xStocks</span>
          <a href="https://tatum.io" target="_blank" rel="noopener noreferrer" className="hover:text-ink-secondary transition-colors">
            tatum.io ↗
          </a>
        </div>
      </footer>
    </div>
  )
}

function GoogleIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/>
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/>
      <path fill="#FBBC05" d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z"/>
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.163 6.656 3.58 9 3.58z"/>
    </svg>
  )
}
