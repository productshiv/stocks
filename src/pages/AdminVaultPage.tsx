import { useCallback, useEffect, useState } from 'react'
import { useGoogleLogin } from '@react-oauth/google'
import { fetchDriveBackup } from '../lib/drive'
import {
  clearAdminSecret,
  fetchDbWallets,
  fetchTatumWallets,
  fetchVaultEntries,
  importDriveBackup,
  loadAdminSecret,
  saveAdminSecret,
  snapshotDbToVault,
  type TatumClientRow,
  type VaultEntryRow,
  type WalletDbRow,
} from '../lib/adminApi'

function evmFromAddresses(addresses: Record<string, string>): string {
  return addresses['bsc-mainnet']
    ?? addresses['ethereum-mainnet']
    ?? Object.entries(addresses).find(([k, v]) => k !== 'solana-mainnet' && v.startsWith('0x'))?.[1]
    ?? '—'
}

function WalletTable({ rows }: { rows: Array<{
  clientId: string
  evm: string
  sol: string
  extra?: string
  tags?: string[]
}> }) {
  if (rows.length === 0) {
    return <p className="text-ink-muted text-sm">No wallets found.</p>
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-hairline">
      <table className="w-full text-left text-xs">
        <thead className="bg-surface-raised text-ink-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Client ID</th>
            <th className="px-3 py-2 font-medium">EVM</th>
            <th className="px-3 py-2 font-medium">Solana</th>
            <th className="px-3 py-2 font-medium">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {rows.map(row => (
            <tr key={row.clientId} className="align-top">
              <td className="px-3 py-2 font-mono break-all text-ink-secondary">{row.clientId}</td>
              <td className="px-3 py-2 font-mono break-all text-ink-muted">{row.evm}</td>
              <td className="px-3 py-2 font-mono break-all text-ink-muted">{row.sol}</td>
              <td className="px-3 py-2 text-ink-muted">
                {row.extra}
                {row.tags?.map(tag => (
                  <span key={tag} className="ml-1 inline-block rounded bg-surface-raised px-1.5 py-0.5 text-[10px]">
                    {tag}
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DriveImportButton({ onLoaded, onError, onStatus }: {
  onLoaded: (json: string) => void
  onError: (msg: string) => void
  onStatus: (msg: string) => void
}) {
  const googleLogin = useGoogleLogin({
    onSuccess: async tokenResponse => {
      onError('')
      onStatus('Reading Google Drive backup…')
      try {
        const raw = await fetchDriveBackup(tokenResponse.access_token)
        if (!raw) {
          onError('No tatum_wallet_v1.json in Drive appData — only the current backup exists there.')
          onStatus('')
          return
        }
        onLoaded(raw)
        onStatus('Drive backup loaded — review and click Import.')
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Drive read failed')
        onStatus('')
      }
    },
    scope: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/drive.appdata',
    ].join(' '),
  })

  return (
    <button type="button" onClick={() => googleLogin()} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
      Load from Google Drive
    </button>
  )
}

export default function AdminVaultPage() {
  const [unlocked, setUnlocked] = useState(() => Boolean(loadAdminSecret()))
  const [secretInput, setSecretInput] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [dbWallets, setDbWallets] = useState<WalletDbRow[]>([])
  const [tatumWallets, setTatumWallets] = useState<TatumClientRow[]>([])
  const [vault, setVault] = useState<VaultEntryRow[]>([])
  const [pasteJson, setPasteJson] = useState('')
  const [importLabel, setImportLabel] = useState('')
  const [importNotes, setImportNotes] = useState('')
  const hasGoogleDrive = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)

  const refreshAll = useCallback(async () => {
    setError('')
    setStatus('Loading…')
    try {
      const [db, tatum, vaultRes] = await Promise.all([
        fetchDbWallets(),
        fetchTatumWallets(200),
        fetchVaultEntries(),
      ])
      setDbWallets(db.wallets)
      setTatumWallets(tatum.wallets.filter(w => w.clientId))
      setVault(vaultRes.entries)
      setStatus('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Load failed')
      setStatus('')
      if (String(err).includes('Unauthorized')) {
        clearAdminSecret()
        setUnlocked(false)
      }
    }
  }, [])

  useEffect(() => {
    if (unlocked) void refreshAll()
  }, [unlocked, refreshAll])

  async function handleUnlock() {
    setError('')
    saveAdminSecret(secretInput.trim())
    setUnlocked(true)
    setSecretInput('')
  }

  function handleLock() {
    clearAdminSecret()
    setUnlocked(false)
    setDbWallets([])
    setTatumWallets([])
    setVault([])
  }

  async function handleImport() {
    setError('')
    setStatus('Importing…')
    try {
      const backup = JSON.parse(pasteJson) as Record<string, unknown>
      await importDriveBackup({
        backup,
        label: importLabel || undefined,
        notes: importNotes || undefined,
      })
      setPasteJson('')
      setImportLabel('')
      setImportNotes('')
      await refreshAll()
      setStatus('Imported to vault.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
      setStatus('')
    }
  }

  async function handleSnapshotDb() {
    setError('')
    setStatus('Snapshotting DB…')
    try {
      const result = await snapshotDbToVault()
      await refreshAll()
      setStatus(`Snapshotted ${result.count} DB wallet(s).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Snapshot failed')
      setStatus('')
    }
  }

  if (!unlocked) {
    return (
      <div className="min-h-screen bg-space text-ink-primary flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface-card p-6 space-y-4 shadow-card">
          <h1 className="text-xl font-bold font-display">Admin wallet vault</h1>
          <p className="text-ink-muted text-sm leading-relaxed">
            Enter <code className="text-xs">ADMIN_SECRET</code> from server env. Stores encrypted Drive backup snapshots for future recovery — never exposes decrypted keys.
          </p>
          <input
            type="password"
            value={secretInput}
            onChange={e => setSecretInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && secretInput) void handleUnlock() }}
            placeholder="Admin secret"
            className="w-full bg-surface-raised border border-hairline rounded-xl px-4 py-2.5 text-sm"
          />
          {error && <p className="text-loss text-sm">{error}</p>}
          <button
            type="button"
            disabled={!secretInput.trim()}
            onClick={() => { void handleUnlock() }}
            className="w-full bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-semibold py-3 rounded-xl"
          >
            Unlock
          </button>
        </div>
      </div>
    )
  }

  const vaultRows = vault.map(v => ({
    clientId: v.clientId,
    evm: v.evmAddress ?? evmFromAddresses(v.addresses),
    sol: v.solanaAddress ?? v.addresses['solana-mainnet'] ?? '—',
    extra: v.label ?? v.source,
    tags: [
      v.hasDriveSnapshot ? 'drive-snapshot' : '',
      v.hasSigningShares ? 'signing' : '',
      v.hasBackupShares ? 'backup' : '',
    ].filter(Boolean),
  }))

  return (
    <div className="min-h-screen bg-space text-ink-primary p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold font-display">Admin wallet vault</h1>
            <p className="text-ink-muted text-sm mt-1">
              Registry for future recovery while you migrate to Solana. Open at <code className="text-xs">#admin</code>.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { void refreshAll() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
              Refresh
            </button>
            <button type="button" onClick={handleLock} className="text-sm px-3 py-2 rounded-xl border border-loss/30 text-loss">
              Lock
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-ink-muted leading-relaxed space-y-1">
          <p className="text-amber-200 font-medium">Drive keeps only one backup file</p>
          <p>
            Google Drive appData stores a single <code>tatum_wallet_v1.json</code>. Creating a new wallet overwrites the previous backup.
            If you replaced your wallet, import an old backup JSON now if you saved it elsewhere, or check Google Drive file version history.
          </p>
        </div>

        {error && <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{error}</p>}
        {status && <p className="text-ink-muted text-xs">{status}</p>}

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Import Drive backup</h2>
          <p className="text-ink-muted text-xs">
            Paste JSON or load current Drive backup. Encrypted shares are stored server-side for later export/recovery with your wallet password.
          </p>
          <div className="flex flex-wrap gap-2">
            {hasGoogleDrive && (
              <DriveImportButton
                onLoaded={setPasteJson}
                onError={setError}
                onStatus={setStatus}
              />
            )}
            <button type="button" onClick={() => { void handleSnapshotDb() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
              Snapshot DB wallets to vault
            </button>
          </div>
          <input
            type="text"
            value={importLabel}
            onChange={e => setImportLabel(e.target.value)}
            placeholder="Label (optional) — e.g. old wallet Mar 2026"
            className="w-full bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm"
          />
          <input
            type="text"
            value={importNotes}
            onChange={e => setImportNotes(e.target.value)}
            placeholder="Notes (optional)"
            className="w-full bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm"
          />
          <textarea
            value={pasteJson}
            onChange={e => setPasteJson(e.target.value)}
            placeholder='Paste Drive backup JSON — { "version": 1, "clientId": "...", ... }'
            rows={8}
            className="w-full bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-xs font-mono"
          />
          <button
            type="button"
            disabled={!pasteJson.trim()}
            onClick={() => { void handleImport() }}
            className="bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-semibold px-4 py-2 rounded-xl text-sm"
          >
            Import to vault
          </button>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Vault ({vault.length})</h2>
          <WalletTable rows={vaultRows} />
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Postgres wallet_clients ({dbWallets.length})</h2>
          <WalletTable rows={dbWallets.map(w => ({
            clientId: w.clientId,
            evm: w.evmAddress ?? evmFromAddresses(w.addresses),
            sol: w.solanaAddress ?? w.addresses['solana-mainnet'] ?? '—',
            extra: w.userId ? `user ${w.userId.slice(0, 8)}…` : '—',
            tags: [w.sharesConfirmed ? 'confirmed' : ''],
          }))} />
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Tatum custodian ({tatumWallets.length})</h2>
          <WalletTable rows={tatumWallets.map(w => ({
            clientId: w.clientId!,
            evm: evmFromAddresses(w.addresses),
            sol: w.addresses['solana-mainnet'] ?? '—',
            extra: w.createdAt?.slice(0, 10) ?? '—',
            tags: [
              w.isAccountAbstracted ? 'AA' : 'legacy',
              `${w.walletCount} wallet(s)`,
            ],
          }))} />
        </section>
      </div>
    </div>
  )
}
