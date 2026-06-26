import { useCallback, useEffect, useState } from 'react'
import { useGoogleLogin } from '@react-oauth/google'
import { fetchDriveBackup, fetchDriveBackupById, listDriveBackups, type DriveBackupFile } from '../lib/drive'
import {
  fetchAdminMe,
  fetchAdminUsers,
  fetchDbWallets,
  fetchTatumWallets,
  fetchVaultEntries,
  grantAdminUser,
  importDriveBackup,
  revokeAdminUser,
  setAdminEmail,
  snapshotDbToVault,
  type AdminUserRow,
  type TatumClientRow,
  type VaultEntryRow,
  type WalletDbRow,
} from '../lib/adminApi'

interface GoogleUser {
  email: string
  name: string
  picture: string
}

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

function GoogleSignInPanel({ onSignedIn }: {
  onSignedIn: (user: GoogleUser, accessToken: string) => void
}) {
  const googleLogin = useGoogleLogin({
    onSuccess: async tokenResponse => {
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
      })
      if (!profileRes.ok) throw new Error('Could not load Google profile')
      const profile = await profileRes.json() as { email?: string; name?: string; picture?: string }
      if (!profile.email) throw new Error('Google account has no email')
      onSignedIn({
        email: profile.email,
        name: profile.name ?? profile.email,
        picture: profile.picture ?? '',
      }, tokenResponse.access_token)
    },
    scope: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/drive.appdata',
    ].join(' '),
  })

  return (
    <div className="min-h-screen bg-space text-ink-primary flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface-card p-6 space-y-4 shadow-card">
        <h1 className="text-xl font-bold font-display">Admin wallet vault</h1>
        <p className="text-ink-muted text-sm leading-relaxed">
          Sign in with Google. Only emails marked as admin in the database can access this page.
        </p>
        <button
          type="button"
          onClick={() => googleLogin()}
          className="w-full bg-primary hover:bg-primary/90 text-white font-semibold py-3 rounded-xl"
        >
          Sign in with Google
        </button>
      </div>
    </div>
  )
}

export default function AdminVaultPage() {
  const hasGoogle = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)
  const [user, setUser] = useState<GoogleUser | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [dbWallets, setDbWallets] = useState<WalletDbRow[]>([])
  const [tatumWallets, setTatumWallets] = useState<TatumClientRow[]>([])
  const [vault, setVault] = useState<VaultEntryRow[]>([])
  const [admins, setAdmins] = useState<AdminUserRow[]>([])
  const [pasteJson, setPasteJson] = useState('')
  const [importLabel, setImportLabel] = useState('')
  const [importNotes, setImportNotes] = useState('')
  const [grantEmail, setGrantEmail] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([])

  const refreshAll = useCallback(async () => {
    if (!user) return
    setError('')
    setWarnings([])
    setStatus('Loading…')
    const results = await Promise.allSettled([
      fetchDbWallets(),
      fetchTatumWallets(50),
      fetchVaultEntries(),
      fetchAdminUsers(),
    ])
    const nextWarnings: string[] = []

    if (results[0].status === 'fulfilled') {
      setDbWallets(results[0].value.wallets)
    } else {
      nextWarnings.push(`Postgres: ${results[0].reason instanceof Error ? results[0].reason.message : 'failed'}`)
    }

    if (results[1].status === 'fulfilled') {
      setTatumWallets(results[1].value.wallets.filter(w => w.clientId))
    } else {
      setTatumWallets([])
      nextWarnings.push(`Tatum: ${results[1].reason instanceof Error ? results[1].reason.message : 'failed'}`)
    }

    if (results[2].status === 'fulfilled') {
      setVault(results[2].value.entries)
    } else {
      nextWarnings.push(`Vault: ${results[2].reason instanceof Error ? results[2].reason.message : 'failed'}`)
    }

    if (results[3].status === 'fulfilled') {
      setAdmins(results[3].value.admins)
    } else {
      nextWarnings.push(`Admins: ${results[3].reason instanceof Error ? results[3].reason.message : 'failed'}`)
    }

    setWarnings(nextWarnings)
    setStatus(nextWarnings.length ? 'Loaded with warnings' : '')
    if (nextWarnings.length === results.length) {
      setError('Could not load admin data — check deploy and database connection')
    }
  }, [user])

  useEffect(() => {
    if (isAdmin) void refreshAll()
  }, [isAdmin, refreshAll])

  async function handleSignedIn(signedInUser: GoogleUser, token: string) {
    setError('')
    setUser(signedInUser)
    setAccessToken(token)
    setAdminEmail(signedInUser.email.toLowerCase())
    try {
      const me = await fetchAdminMe(signedInUser.email)
      setIsAdmin(me.admin)
      if (me.admins?.length) setAdmins(me.admins)
      if (!me.admin) {
        setError(`${signedInUser.email} is not an admin. Ask an existing admin to grant access.`)
      }
    } catch (err) {
      setIsAdmin(false)
      setError(err instanceof Error ? err.message : 'Admin check failed')
    }
  }

  function handleSignOut() {
    setUser(null)
    setAccessToken(null)
    setIsAdmin(null)
    setAdminEmail(null)
    setDbWallets([])
    setTatumWallets([])
    setVault([])
    setAdmins([])
    setError('')
    setStatus('')
  }

  async function handleListDrive() {
    if (!accessToken) return
    setError('')
    setStatus('Listing Drive backups…')
    try {
      const files = await listDriveBackups(accessToken)
      setDriveFiles(files)
      setStatus(files.length ? `Found ${files.length} Drive backup(s).` : 'No Drive backups found.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive list failed')
      setStatus('')
    }
  }

  async function handleLoadDrive(fileId?: string) {
    if (!accessToken) return
    setError('')
    setStatus('Reading Google Drive backup…')
    try {
      const raw = fileId
        ? await fetchDriveBackupById(accessToken, fileId)
        : await fetchDriveBackup(accessToken)
      if (!raw) {
        setError('No active Drive backup found.')
        setStatus('')
        return
      }
      setPasteJson(raw)
      setStatus('Drive backup loaded — review and click Import.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive read failed')
      setStatus('')
    }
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

  async function handleGrantAdmin() {
    setError('')
    const email = grantEmail.trim()
    try {
      await grantAdminUser(email)
      setGrantEmail('')
      await refreshAll()
      setStatus(`Granted admin to ${email}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Grant failed')
    }
  }

  async function handleRevokeAdmin(email: string) {
    setError('')
    try {
      await revokeAdminUser(email)
      await refreshAll()
      setStatus(`Revoked admin for ${email}`)
      if (email.toLowerCase() === user?.email.toLowerCase()) {
        setIsAdmin(false)
        setError('You revoked your own admin access.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  if (!hasGoogle) {
    return (
      <div className="min-h-screen bg-space text-ink-primary flex items-center justify-center p-6">
        <p className="text-ink-muted text-sm">VITE_GOOGLE_CLIENT_ID is not configured.</p>
      </div>
    )
  }

  if (!user) {
    return <GoogleSignInPanel onSignedIn={handleSignedIn} />
  }

  if (isAdmin === false) {
    return (
      <div className="min-h-screen bg-space text-ink-primary flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface-card p-6 space-y-4">
          <h1 className="text-xl font-bold font-display">Access denied</h1>
          <p className="text-ink-muted text-sm">{user.email} is not an admin.</p>
          {error && <p className="text-loss text-sm">{error}</p>}
          <button type="button" onClick={handleSignOut} className="btn-ghost border border-hairline w-full py-2 rounded-xl text-sm">
            Sign out
          </button>
        </div>
      </div>
    )
  }

  if (isAdmin === null) {
    return (
      <div className="min-h-screen bg-space text-ink-primary flex items-center justify-center p-6">
        <p className="text-ink-muted text-sm">Checking admin access…</p>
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
              Signed in as <span className="text-ink-secondary">{user.email}</span> · <code className="text-xs">#admin</code>
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { void refreshAll() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
              Refresh
            </button>
            <button type="button" onClick={handleSignOut} className="text-sm px-3 py-2 rounded-xl border border-hairline text-ink-muted">
              Sign out
            </button>
          </div>
        </div>

        <section className="space-y-3 rounded-xl border border-hairline bg-surface-card p-4">
          <h2 className="text-lg font-semibold">Admins ({admins.length})</h2>
          <ul className="space-y-2 text-sm">
            {admins.map(a => (
              <li key={a.email} className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2 last:border-0">
                <div>
                  <p className="text-ink-secondary">{a.email}</p>
                  <p className="text-ink-muted text-[10px]">
                    since {a.createdAt.slice(0, 10)}
                    {a.grantedBy ? ` · by ${a.grantedBy}` : ''}
                  </p>
                </div>
                {admins.length > 1 && (
                  <button
                    type="button"
                    onClick={() => { void handleRevokeAdmin(a.email) }}
                    className="text-xs text-loss hover:text-loss/80"
                  >
                    Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2 pt-2">
            <input
              type="email"
              value={grantEmail}
              onChange={e => setGrantEmail(e.target.value)}
              placeholder="email@example.com"
              className="flex-1 min-w-[200px] bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={!grantEmail.includes('@')}
              onClick={() => { void handleGrantAdmin() }}
              className="bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-medium px-4 py-2 rounded-xl text-sm"
            >
              Grant admin
            </button>
          </div>
        </section>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-ink-muted leading-relaxed">
          <p className="text-amber-200 font-medium">Drive backups are versioned</p>
          <p>
            The active file is <code>tatum_wallet_v1.json</code>. Before each save, the previous active file is renamed with a timestamp
            (e.g. <code>tatum_wallet_v1_2026-06-26T12-00-00-000Z.json</code>) so wallet upgrades do not delete older backups.
          </p>
        </div>

        {error && <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{error}</p>}
        {warnings.length > 0 && (
          <div className="text-amber-200 text-xs bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2 space-y-1">
            {warnings.map(w => <p key={w}>{w}</p>)}
          </div>
        )}
        {status && <p className="text-ink-muted text-xs">{status}</p>}

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Import Drive backup</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { void handleLoadDrive() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
              Load active backup
            </button>
            <button type="button" onClick={() => { void handleListDrive() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
              List all Drive backups
            </button>
            <button type="button" onClick={() => { void handleSnapshotDb() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
              Snapshot DB wallets to vault
            </button>
          </div>
          {driveFiles.length > 0 && (
            <ul className="rounded-xl border border-hairline divide-y divide-hairline text-xs">
              {driveFiles.map(file => (
                <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div>
                    <p className="text-ink-secondary font-mono break-all">{file.name}</p>
                    {file.modifiedTime && (
                      <p className="text-ink-muted text-[10px]">{file.modifiedTime.slice(0, 19).replace('T', ' ')} UTC</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => { void handleLoadDrive(file.id) }}
                    className="text-accent hover:text-accent-hover font-medium shrink-0"
                  >
                    Load
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input
            type="text"
            value={importLabel}
            onChange={e => setImportLabel(e.target.value)}
            placeholder="Label (optional)"
            className="w-full bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-sm"
          />
          <textarea
            value={pasteJson}
            onChange={e => setPasteJson(e.target.value)}
            placeholder='Paste Drive backup JSON'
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
            tags: [w.isAccountAbstracted ? 'AA' : 'legacy', `${w.walletCount} wallet(s)`],
          }))} />
        </section>
      </div>
    </div>
  )
}
