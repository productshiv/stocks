import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../contexts/AuthContext'
import {
  exportWalletPrivateKeys,
  persistRetrofitBackupShares,
  type ExportedKeys,
} from '../lib/walletExport'

interface ExportKeyModalProps {
  onClose: () => void
}

export default function ExportKeyModal({ onClose }: ExportKeyModalProps) {
  const { walletBackup } = useAuth()
  const [step, setStep] = useState<'warn' | 'password' | 'keys'>('warn')
  const [acknowledged, setAcknowledged] = useState(false)
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [keys, setKeys] = useState<ExportedKeys | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const isLegacyWallet = !walletBackup?.encryptedBackupShares?.secp256k1
    || !walletBackup?.encryptedBackupShares?.ed25519

  async function handleExport() {
    if (!walletBackup?.clientId) {
      setError('Wallet not unlocked')
      return
    }
    setLoading(true)
    setError('')
    setStatus(isLegacyWallet ? 'Creating backup shares for your legacy wallet…' : 'Preparing export…')
    try {
      const exported = await exportWalletPrivateKeys({
        password,
        walletBackup,
        onProgress: setStatus,
      })
      if (exported.backupShares) {
        setStatus('Saving backup shares for next time…')
        await persistRetrofitBackupShares({
          walletBackup,
          password,
          secp256k1BackupShare: exported.backupShares.secp256k1,
          ed25519BackupShare: exported.backupShares.ed25519,
        })
      }
      setKeys(exported)
      setStep('keys')
      setPassword('')
      setStatus('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed')
      setStatus('')
    } finally {
      setLoading(false)
    }
  }

  async function copyValue(label: string, value: string) {
    await navigator.clipboard.writeText(value)
    setCopied(label)
    setTimeout(() => setCopied(null), 2000)
  }

  return createPortal(
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[70] p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-card border border-hairline rounded-2xl w-full max-w-md shadow-card-hover max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-hairline">
          <div>
            <h2 className="text-ink-primary font-bold text-lg font-display">Export private key</h2>
            <p className="text-ink-muted text-xs mt-0.5">Self-custody escape hatch</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-ink-muted hover:text-ink-primary w-8 h-8 flex items-center justify-center rounded-lg hover:bg-surface-raised"
          >
            ✕
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {step === 'warn' && (
            <>
              <div className="rounded-xl border border-loss/30 bg-loss-muted/40 px-4 py-3 space-y-2">
                <p className="text-loss text-sm font-medium">This exposes full control of your wallet</p>
                <ul className="text-ink-muted text-xs space-y-1.5 list-disc pl-4">
                  <li>Anyone with these keys can steal all funds</li>
                  <li>Never share them or paste into untrusted sites</li>
                  <li>Import into MetaMask (EVM) or Phantom (Solana) to move funds manually</li>
                  <li>Export disables in-app MPC signing for this wallet</li>
                </ul>
              </div>
              {isLegacyWallet && (
                <p className="text-ink-muted text-xs leading-relaxed rounded-xl border border-hairline px-3 py-2">
                  Older wallets will derive backup shares from your saved signing key first — this is normal and may take a few seconds.
                </p>
              )}
              <label className="flex items-start gap-2 text-sm text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={e => setAcknowledged(e.target.checked)}
                  className="mt-0.5"
                />
                I understand the risks and will store these keys securely offline
              </label>
              <button
                type="button"
                disabled={!acknowledged}
                onClick={() => setStep('password')}
                className="w-full bg-loss hover:bg-loss/90 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-all"
              >
                Continue
              </button>
            </>
          )}

          {step === 'password' && (
            <>
              <p className="text-ink-muted text-sm">
                Enter your wallet password. Keys are reconstructed locally in this browser — they never leave your device except when you copy them.
              </p>
              <div>
                <label className="text-ink-secondary text-xs font-medium mb-1.5 block">Wallet password</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && password && !loading) void handleExport()
                  }}
                  className="w-full bg-surface-raised border border-hairline rounded-xl px-4 py-2.5 text-ink-primary text-sm focus:outline-none focus:border-primary/50"
                />
              </div>
              {error && (
                <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{error}</p>
              )}
              {status && (
                <p className="text-ink-muted text-xs text-center">{status}</p>
              )}
              <button
                type="button"
                disabled={loading || !password}
                onClick={() => { void handleExport() }}
                className="w-full bg-loss hover:bg-loss/90 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-all"
              >
                {loading ? 'Exporting…' : 'Export keys'}
              </button>
            </>
          )}

          {step === 'keys' && keys && (
            <>
              {keys.retrofittedBackup && (
                <p className="text-amber-400 text-xs bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                  Backup shares were created from your legacy wallet and saved for future use.
                </p>
              )}
              {keys.evmPrivateKey && (
                <KeyBlock
                  label="EVM private key"
                  hint={keys.evmAddress ? `Address: ${keys.evmAddress}` : 'Use in MetaMask → Import account'}
                  value={keys.evmPrivateKey}
                  copied={copied === 'evm'}
                  onCopy={() => { void copyValue('evm', keys.evmPrivateKey!) }}
                />
              )}
              {keys.solanaPrivateKey && (
                <KeyBlock
                  label="Solana private key"
                  hint={keys.solanaAddress ? `Address: ${keys.solanaAddress}` : 'Use in Phantom → Import private key'}
                  value={keys.solanaPrivateKey}
                  copied={copied === 'sol'}
                  onCopy={() => { void copyValue('sol', keys.solanaPrivateKey!) }}
                />
              )}
              <p className="text-ink-muted text-[11px] leading-relaxed">
                Keys are shown only in this session. Close this window when done — they are not saved in the app.
              </p>
              <button type="button" onClick={onClose} className="w-full btn-ghost border border-hairline">
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function KeyBlock({
  label, hint, value, copied, onCopy,
}: {
  label: string
  hint: string
  value: string
  copied: boolean
  onCopy: () => void
}) {
  return (
    <div className="rounded-xl border border-hairline bg-surface-raised p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-ink-primary text-sm font-medium">{label}</p>
        <button
          type="button"
          onClick={onCopy}
          className="text-xs text-accent hover:text-accent-hover font-medium shrink-0"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="text-ink-muted text-[11px]">{hint}</p>
      <p className="text-ink-secondary text-xs font-mono break-all select-all">{value}</p>
    </div>
  )
}
