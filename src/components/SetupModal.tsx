import { useState, useRef, useEffect } from 'react'
import type { WalletStatus } from '../contexts/AuthContext'

interface SetupModalProps {
  mode: 'create' | 'restore' | 'recreate'
  userName: string
  walletStatus: WalletStatus
  error?: string
  onSubmit: (password: string) => void
  onComplete: () => void
  onDeferUpgrade?: () => void
}

const MAGIC_MESSAGES = [
  'Setting things up…',
  'Preparing your portfolio…',
  'Connecting to markets…',
  'Almost there…',
]

export default function SetupModal({
  mode, userName, walletStatus, error, onSubmit, onComplete, onDeferUpgrade,
}: SetupModalProps) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [validationError, setValidationError] = useState('')
  const [msgIdx, setMsgIdx] = useState(0)
  const [showSuccess, setShowSuccess] = useState(false)
  const wasBusy = useRef(false)
  const completedRef = useRef(false)
  const onCompleteRef = useRef(onComplete)
  const inputRef = useRef<HTMLInputElement>(null)

  onCompleteRef.current = onComplete

  const isCreate = mode === 'create' || mode === 'recreate'
  const isBusy = walletStatus === 'provisioning' || walletStatus === 'restoring'
  const showForm = !isBusy && !showSuccess && walletStatus !== 'ready'

  useEffect(() => {
    if (isBusy) wasBusy.current = true
  }, [isBusy])

  useEffect(() => {
    if (wasBusy.current && walletStatus === 'ready' && !completedRef.current) {
      completedRef.current = true
      setShowSuccess(true)
      const t = setTimeout(() => onCompleteRef.current(), 2400)
      return () => clearTimeout(t)
    }
  }, [walletStatus])

  useEffect(() => {
    if (!isBusy) return
    const id = setInterval(() => setMsgIdx(i => (i + 1) % MAGIC_MESSAGES.length), 1800)
    return () => clearInterval(id)
  }, [isBusy])

  useEffect(() => {
    if (showForm) inputRef.current?.focus()
  }, [showForm])

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError('')
    if (password.length < 8) {
      setValidationError('Use at least 8 characters')
      return
    }
    if (isCreate && password !== confirm) {
      setValidationError('Passwords don\'t match')
      return
    }
    onSubmit(password)
  }

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-[60] p-4 animate-fade-in">
      <div className="bg-surface-card/95 border border-hairline rounded-2xl w-full max-w-sm shadow-card-hover animate-slide-up overflow-hidden backdrop-blur-2xl">

        {showSuccess ? (
          <SuccessScreen userName={userName} />
        ) : isBusy ? (
          <MagicScreen message={MAGIC_MESSAGES[msgIdx]} isRestore={mode === 'restore'} />
        ) : (
          <>
            <div className="px-6 pt-6 pb-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-primary-muted border border-primary/15 flex items-center justify-center mx-auto mb-4 text-primary">
                {mode === 'recreate' ? <BoltIcon /> : isCreate ? <SparkIcon /> : <WaveIcon />}
              </div>
              <h2 className="text-ink-primary font-bold text-xl">
                {mode === 'recreate'
                  ? 'Upgrade your wallet'
                  : isCreate
                    ? `Welcome, ${userName.split(' ')[0]}!`
                    : 'Welcome back'}
              </h2>
              <p className="text-ink-secondary text-sm mt-1">
                {mode === 'recreate'
                  ? 'Upgrade to a gasless wallet (account abstraction). Export or withdraw from your old Ethereum address first — your new deposit address will differ.'
                  : isCreate
                    ? 'Pick a password to secure your account.'
                    : 'Enter your password to continue.'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-3">
              <div>
                <label className="text-ink-secondary text-xs font-medium block mb-1.5">Password</label>
                <div className="relative">
                  <input
                    ref={inputRef}
                    type={show ? 'text' : 'password'}
                    placeholder={isCreate ? 'Create a password…' : 'Your password…'}
                    value={password}
                    onChange={e => { setPassword(e.target.value); setValidationError('') }}
                    autoComplete={isCreate ? 'new-password' : 'current-password'}
                    className="input-elegant pr-10"
                  />
                  <button type="button" onClick={() => setShow(s => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-secondary" tabIndex={-1} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </div>
              </div>

              {isCreate && (
                <div>
                  <label className="text-ink-secondary text-xs font-medium block mb-1.5">Confirm password</label>
                  <input
                    type={show ? 'text' : 'password'}
                    placeholder="Repeat password…"
                    value={confirm}
                    onChange={e => { setConfirm(e.target.value); setValidationError('') }}
                    autoComplete="new-password"
                    className="input-elegant"
                  />
                </div>
              )}

              {(validationError || error) && (
                <p className="text-loss text-xs text-center">{validationError || error}</p>
              )}

              <button
                type="submit"
                disabled={!password || (isCreate && password !== confirm)}
                className="w-full bg-neon-cyan text-[#04121A] disabled:opacity-40 font-semibold py-3 rounded-xl transition-all text-sm mt-1 shadow-glow hover:brightness-110"
              >
                {mode === 'recreate' ? 'Upgrade wallet' : isCreate ? 'Continue' : 'Sign in'}
              </button>

              {mode === 'recreate' && onDeferUpgrade && (
                <button
                  type="button"
                  onClick={onDeferUpgrade}
                  className="w-full text-ink-muted hover:text-ink-secondary text-xs py-2 transition-colors"
                >
                  Keep current wallet for now
                </button>
              )}

              {isCreate && (
                <p className="text-ink-muted text-xs text-center leading-relaxed">
                  Your account is backed up securely. We never see your password.
                </p>
              )}
            </form>
          </>
        )}
      </div>
    </div>
  )
}

function MagicScreen({ message, isRestore }: { message: string; isRestore: boolean }) {
  return (
    <div className="px-8 py-14 flex flex-col items-center text-center">
      <div className="relative w-20 h-20 mb-6">
        <div className="absolute inset-0 rounded-full bg-primary/15 animate-ping opacity-40" />
        <div className="relative w-20 h-20 rounded-full bg-primary-muted border border-primary/20 flex items-center justify-center text-primary animate-float">
          {isRestore ? <UnlockIcon /> : <WandIcon />}
        </div>
      </div>
      <h2 className="text-ink-primary font-bold text-lg mb-2">
        {isRestore ? 'Unlocking your account…' : 'Working our magic…'}
      </h2>
      <p className="text-ink-secondary text-sm transition-all duration-500">{message}</p>
      <div className="flex gap-1.5 mt-8">
        {[0, 1, 2].map(i => (
          <div
            key={i}
            className="w-2 h-2 rounded-full bg-primary animate-bounce"
            style={{ animationDelay: `${i * 0.15}s` }}
          />
        ))}
      </div>
    </div>
  )
}

function SuccessScreen({ userName }: { userName: string }) {
  return (
    <div className="px-8 py-14 flex flex-col items-center text-center">
      <div className="w-20 h-20 rounded-full bg-gain/15 border-2 border-gain flex items-center justify-center mb-6 animate-success-pop">
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none" className="text-gain">
          <path
            d="M8 18l7 7 13-14"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-success-draw"
            style={{ strokeDasharray: 40, strokeDashoffset: 40 }}
          />
        </svg>
      </div>
      <h2 className="text-ink-primary font-bold text-xl mb-2">You're all set!</h2>
      <p className="text-ink-secondary text-sm">
        Welcome aboard, {userName.split(' ')[0]}. Your portfolio is ready.
      </p>
    </div>
  )
}

function BoltIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function SparkIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

function WaveIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4 12c1.5-2 3-3 4.5-3S11.5 11 13 12s3 3 4.5 3 3-1 4.5-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="16" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M1.5 9s2.5-5 7.5-5 7.5 5 7.5 5-2.5 5-7.5 5-7.5-5-7.5-5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="9" cy="9" r="2.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M3 3l12 12M7.4 7.5A2.2 2.2 0 0 0 10.5 10.6M5.2 5.4C3.3 6.5 1.5 9 1.5 9s2.5 5 7.5 5c1.4 0 2.6-.3 3.7-.8M8.1 4.1C8.4 4 8.7 4 9 4c5 0 7.5 5 7.5 5a13 13 0 0 1-1.9 2.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function UnlockIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden>
      <rect x="6" y="12" width="16" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="M10 12V8.5a4 4 0 0 1 7.5-2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="14" cy="18" r="1.6" fill="currentColor" />
    </svg>
  )
}

function WandIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden>
      <path d="M5 23l11-11 3 3L8 26 5 23z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M18 5v3M22.5 9.5l-2 2M23 14h-3M14 5l2 2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}
