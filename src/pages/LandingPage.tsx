import { useAuth } from '../contexts/AuthContext'
import AssetIcon from '../components/AssetIcon'
import ThemeToggle from '../components/ThemeToggle'
import StonksLogo from '../components/StonksLogo'
import { BRAND_NAME } from '../lib/brand'

const PREVIEW_TICKERS = [
  { symbol: 'NVDAx', name: 'NVIDIA', price: '$143.82', change: '+2.14%', pos: true },
  { symbol: 'AAPLx', name: 'Apple', price: '$213.55', change: '+0.87%', pos: true },
  { symbol: 'TSLAx', name: 'Tesla', price: '$248.90', change: '-1.23%', pos: false },
  { symbol: 'MSFTx', name: 'Microsoft', price: '$415.20', change: '+1.05%', pos: true },
  { symbol: 'SPYx', name: 'S&P 500', price: '$563.40', change: '+0.43%', pos: true },
  { symbol: 'GOOGLx', name: 'Alphabet', price: '$178.50', change: '+0.62%', pos: true },
]

const FEATURES = [
  {
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
        <path d="M3 14l4-4 3 3 7-7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M13 6h4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    title: 'US Stocks & ETFs',
    desc: 'NVIDIA, Apple, Tesla, S&P 500 and more — tokenized and tradable from one dashboard.',
    glow: 'bg-primary/20',
  },
  {
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
        <path d="M10 3v8M10 14.5v.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 3a7 7 0 0 1 6.1 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    title: 'Instant Setup',
    desc: 'Sign in with Google and start in under a minute. No paperwork, no brokerage forms.',
    glow: 'bg-secondary/20',
  },
  {
    icon: (
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
        <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 6v4l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    title: 'Trade 24/7',
    desc: 'Markets never sleep here. Buy and sell around the clock, whenever it suits you.',
    glow: 'bg-gain/20',
  },
]

export default function LandingPage() {
  const { signIn, loading } = useAuth()

  return (
    <div className="relative min-h-screen bg-space flex flex-col overflow-hidden">
      <div className="fixed inset-0 pointer-events-none bg-grid" />
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/4 w-[600px] h-[400px] bg-primary/10 rounded-full blur-[120px] animate-glow-pulse" />
        <div className="absolute top-1/4 right-0 w-[500px] h-[400px] bg-secondary/10 rounded-full blur-[120px] animate-glow-pulse" style={{ animationDelay: '1.5s' }} />
      </div>

      <header className="relative z-10 border-b border-hairline bg-panel backdrop-blur-2xl">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <StonksLogo variant="full" size="md" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              onClick={signIn}
              disabled={loading}
              className="flex items-center gap-2 bg-surface-card hover:bg-surface-hover border border-hairline text-ink-primary text-sm font-medium px-4 py-2 rounded-xl transition-all disabled:opacity-50"
            >
              <GoogleIcon />
              Sign in
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1">
        <section className="max-w-6xl mx-auto px-6 pt-12 pb-16 sm:pt-16">
          {/* Hero glass panel — mirrors the dashboard hero */}
          <div className="relative overflow-hidden rounded-3xl glass p-10 sm:p-16 text-center">
            <div className="absolute inset-0 bg-grid opacity-60" />
            <span className="pointer-events-none absolute -top-24 left-1/4 w-72 h-72 rounded-full bg-primary/20 blur-[100px]" />
            <span className="pointer-events-none absolute -bottom-24 right-1/4 w-72 h-72 rounded-full bg-secondary/20 blur-[100px]" />

            <div className="relative">
              <div className="inline-flex items-center gap-2 bg-panel-2 border border-hairline text-primary text-caption font-medium px-3 py-1.5 rounded-full mb-8 backdrop-blur-md">
                <span className="w-1.5 h-1.5 rounded-full bg-gain animate-pulse-dot shadow-glow-gain" />
                Live prices · Updated every 30s
              </div>

              <h1 className="text-h1 sm:text-[56px] font-bold font-display leading-[1.05] max-w-3xl mx-auto mb-6">
                Invest in the <span className="text-gradient">stocks you believe in</span>
              </h1>

              <p className="text-lead text-ink-secondary max-w-xl mx-auto mb-10">
                Trade NVIDIA, Apple, Tesla and the S&amp;P 500 from anywhere. Sign in with Google — no brokerage forms, no waiting.
              </p>

              <button
                onClick={signIn}
                disabled={loading}
                className="inline-flex items-center gap-3 bg-neon-cyan text-[#04121A] disabled:opacity-50 font-semibold px-8 py-3.5 rounded-xl transition-all shadow-glow hover:brightness-110 text-body"
              >
                {loading ? (
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="animate-spin">
                    <circle cx="9" cy="9" r="7" stroke="#04121A" strokeWidth="2" strokeOpacity="0.3" />
                    <path d="M9 2a7 7 0 0 1 7 7" stroke="#04121A" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                ) : (
                  <GoogleIcon size={18} />
                )}
                Get started — it&apos;s free
              </button>
            </div>
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-6 pb-16">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {FEATURES.map(f => (
              <div key={f.title} className="card-interactive p-6 space-y-3 relative overflow-hidden">
                <span className={`pointer-events-none absolute -top-10 -right-10 w-28 h-28 rounded-full blur-3xl ${f.glow}`} />
                <div className="relative w-11 h-11 rounded-xl bg-panel-2 border border-hairline flex items-center justify-center text-primary">
                  {f.icon}
                </div>
                <div className="relative">
                  <p className="text-ink-primary font-semibold text-body font-display">{f.title}</p>
                  <p className="text-ink-secondary text-caption mt-1 leading-relaxed">{f.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="max-w-6xl mx-auto px-6 pb-24">
          <p className="text-ink-muted text-caption uppercase tracking-widest mb-4 text-center">Preview markets</p>
          <div className="card overflow-hidden relative">
            <div className="absolute inset-0 bg-bg/40 backdrop-blur-[3px] z-10 flex items-center justify-center">
              <button onClick={signIn} className="btn-primary px-6 py-2.5">
                Sign in to view markets
              </button>
            </div>

            <div className="grid grid-cols-[2fr_1fr_1fr_80px] px-5 py-3 border-b border-hairline bg-panel-2">
              {['Stock', 'Price', '24h', ''].map(h => (
                <span key={h} className="text-ink-muted text-caption font-medium uppercase tracking-wider last:text-right">{h}</span>
              ))}
            </div>

            {PREVIEW_TICKERS.map(t => (
              <div key={t.symbol} className="grid grid-cols-[2fr_1fr_1fr_80px] items-center px-5 py-3.5 border-b border-hairline last:border-0">
                <div className="flex items-center gap-3">
                  <AssetIcon symbol={t.symbol} size={32} />
                  <div>
                    <p className="text-ink-primary text-sm font-medium">{t.name}</p>
                    <p className="text-ink-muted text-caption">{t.symbol.replace('x', '')}</p>
                  </div>
                </div>
                <p className="text-ink-primary text-sm font-mono">{t.price}</p>
                <p className={`text-sm font-mono ${t.pos ? 'text-gain' : 'text-loss'}`}>{t.change}</p>
                <div className="flex justify-end">
                  <span className="text-caption bg-gain/15 text-gain border border-gain/30 px-2.5 py-1 rounded-lg font-medium">Buy</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-hairline bg-panel backdrop-blur-xl px-6 py-5">
        <div className="max-w-6xl mx-auto flex items-center justify-between text-ink-muted text-caption">
          <span>© {BRAND_NAME}</span>
          <span>Not investment advice</span>
        </div>
      </footer>
    </div>
  )
}

function GoogleIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.163 6.656 3.58 9 3.58z" />
    </svg>
  )
}
