import { useState, useRef, useEffect } from 'react'

interface PasswordModalProps {
  mode: 'create' | 'restore'
  userName: string
  error?: string
  loading?: boolean
  onSubmit: (password: string) => void
}

export default function PasswordModal({ mode, userName, error, loading, onSubmit }: PasswordModalProps) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [validationError, setValidationError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError('')

    if (password.length < 8) {
      setValidationError('Password must be at least 8 characters')
      return
    }

    if (mode === 'create' && password !== confirm) {
      setValidationError('Passwords do not match')
      return
    }

    onSubmit(password)
  }

  const isCreate = mode === 'create'

  return (
    <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[60] p-4 animate-fade-in">
      <div className="bg-surface-card border border-surface-border rounded-2xl w-full max-w-sm shadow-2xl animate-slide-up">

        {/* Header */}
        <div className="px-6 pt-6 pb-4 text-center">
          {/* Shield icon */}
          <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto mb-4">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-accent">
              <path d="M12 2L4 6v6c0 5.25 3.5 10.15 8 11.5C16.5 22.15 20 17.25 20 12V6L12 2z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" fill="currentColor" fillOpacity="0.1"/>
              <path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>

          <h2 className="text-ink-primary font-bold text-xl">
            {isCreate ? 'Secure your wallet' : 'Welcome back'}
          </h2>
          <p className="text-ink-secondary text-sm mt-1">
            {isCreate
              ? `Hi ${userName}! Set a transaction password to protect your wallet.`
              : `Enter your password to unlock ${userName}'s wallet.`}
          </p>
        </div>

        {/* Explainer pill */}
        <div className="mx-6 mb-4 flex gap-2 items-start bg-accent/5 border border-accent/15 rounded-xl px-3 py-2.5">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-accent flex-shrink-0 mt-0.5">
            <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.2"/>
            <path d="M7 6v4M7 4.5v.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
          </svg>
          <p className="text-accent/80 text-xs leading-relaxed">
            {isCreate
              ? 'This password encrypts your signing key. You\'ll need it every time you make a transaction.'
              : 'Your wallet is encrypted. Enter your password to approve transactions and view holdings.'}
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-3">
          <div>
            <label className="text-ink-secondary text-xs font-medium uppercase tracking-wider block mb-1.5">
              Transaction Password
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                type={show ? 'text' : 'password'}
                placeholder={isCreate ? 'Create a strong password…' : 'Enter your password…'}
                value={password}
                onChange={e => { setPassword(e.target.value); setValidationError('') }}
                autoComplete={isCreate ? 'new-password' : 'current-password'}
                className="w-full bg-surface-raised border border-surface-border rounded-xl px-4 py-3 pr-10 text-sm text-ink-primary placeholder-ink-muted focus:outline-none focus:border-accent/60 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShow(s => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-secondary transition-colors"
                tabIndex={-1}
              >
                {show ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
          </div>

          {isCreate && (
            <div>
              <label className="text-ink-secondary text-xs font-medium uppercase tracking-wider block mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  type={show ? 'text' : 'password'}
                  placeholder="Repeat password…"
                  value={confirm}
                  onChange={e => { setConfirm(e.target.value); setValidationError('') }}
                  autoComplete="new-password"
                  className="w-full bg-surface-raised border border-surface-border rounded-xl px-4 py-3 pr-10 text-sm text-ink-primary placeholder-ink-muted focus:outline-none focus:border-accent/60 transition-colors"
                />
                {confirm && (
                  <div className={`absolute right-3 top-1/2 -translate-y-1/2 ${confirm === password ? 'text-gain' : 'text-loss'}`}>
                    {confirm === password ? <CheckIcon /> : <XIcon />}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Strength hint for create mode */}
          {isCreate && password.length > 0 && (
            <StrengthBar password={password} />
          )}

          {/* Error */}
          {(validationError || error) && (
            <div className="flex gap-2 items-start bg-loss/5 border border-loss/20 rounded-xl px-3 py-2.5">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="text-loss flex-shrink-0 mt-0.5">
                <circle cx="6" cy="6" r="5.5" stroke="currentColor" strokeWidth="1.2"/>
                <path d="M6 4v2.5M6 8v.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
              </svg>
              <p className="text-loss text-xs">{validationError || error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !password || (isCreate && password !== confirm)}
            className="w-full flex items-center justify-center gap-2 bg-accent hover:bg-accent-hover disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-all text-sm mt-1"
          >
            {loading ? (
              <>
                <SpinnerIcon />
                {isCreate ? 'Creating wallet…' : 'Unlocking…'}
              </>
            ) : (
              isCreate ? 'Create Wallet' : 'Unlock Wallet'
            )}
          </button>

          {isCreate && (
            <p className="text-ink-muted text-xs text-center leading-relaxed">
              Your wallet is backed up to Google Drive — encrypted with this password. We never see your keys.
            </p>
          )}
        </form>
      </div>
    </div>
  )
}

function StrengthBar({ password }: { password: string }) {
  let strength = 0
  if (password.length >= 8) strength++
  if (password.length >= 12) strength++
  if (/[A-Z]/.test(password)) strength++
  if (/[0-9]/.test(password)) strength++
  if (/[^A-Za-z0-9]/.test(password)) strength++

  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very Strong']
  const colors = ['', 'bg-loss', 'bg-amber-500', 'bg-yellow-400', 'bg-gain', 'bg-gain']

  return (
    <div className="space-y-1">
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map(i => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-all ${
              i <= strength ? colors[strength] : 'bg-surface-border'
            }`}
          />
        ))}
      </div>
      <p className={`text-xs font-medium ${strength <= 1 ? 'text-loss' : strength <= 2 ? 'text-amber-400' : 'text-gain'}`}>
        {labels[strength]}
      </p>
    </div>
  )
}

function EyeIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
      <path d="M1 7.5C1 7.5 3.5 3 7.5 3s6.5 4.5 6.5 4.5S11.5 12 7.5 12 1 7.5 1 7.5z" stroke="currentColor" strokeWidth="1.2"/>
      <circle cx="7.5" cy="7.5" r="2" stroke="currentColor" strokeWidth="1.2"/>
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
      <path d="M1 1l13 13M6.3 4.3A5.5 5.5 0 0 1 7.5 4c4 0 6.5 3.5 6.5 3.5a12 12 0 0 1-1.8 2.2M10.6 10.6A5.5 5.5 0 0 1 7.5 11C3.5 11 1 7.5 1 7.5A12 12 0 0 1 4.4 4.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path d="M2 7l3.5 3.5L12 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

function XIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  )
}

function SpinnerIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="animate-spin">
      <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.3"/>
      <path d="M7 1.5A5.5 5.5 0 0 1 12.5 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  )
}
