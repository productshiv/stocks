import { useCallback, useEffect, useState } from 'react'
import { useGoogleLogin } from '@react-oauth/google'
import { useAuth } from '../contexts/AuthContext'
import { useAdmin } from '../hooks/useAdmin'
import ExportKeyModal from '../components/ExportKeyModal'
import { fetchDriveBackup, fetchDriveBackupById, listDriveBackups, type DriveBackupFile } from '../lib/drive'
import { fetchPortfolioAllChains, fetchDepositActions, formatBalance, formatUsd } from '../lib/api'
import { chainLabel, explorerTxUrl, LEGACY_DEPOSIT_SOURCE_CHAINS } from '../lib/chains'
import { getEvmAddress } from '../lib/wallets'
import type { PortfolioItem, DepositAction } from '../types'
import {
  fetchAdminUsers,
  fetchAppSettings,
  fetchDbWallets,
  fetchTatumWallets,
  fetchVaultEntries,
  grantAdminUser,
  importDriveBackup,
  revokeAdminUser,
  fetchAdminActivity,
  setAppActiveChain,
  setAppCommission,
  snapshotDbToVault,
  type AdminActivityResponse,
  type AdminUserRow,
  type AppSettingsResponse,
  type TatumClientRow,
  type VaultEntryRow,
  type WalletDbRow,
} from '../lib/adminApi'
import { useAppConfig } from '../contexts/ConfigContext'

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

function LegacyOnChainBalances({ defaultAddress }: { defaultAddress: string }) {
  const [address, setAddress] = useState(defaultAddress)
  const [holdings, setHoldings] = useState<PortfolioItem[]>([])
  const [totalUsd, setTotalUsd] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (defaultAddress && !address) setAddress(defaultAddress)
  }, [defaultAddress, address])

  async function load() {
    const trimmed = address.trim()
    if (!trimmed.startsWith('0x')) {
      setError('Enter a valid EVM address (0x…)')
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await fetchPortfolioAllChains(trimmed)
      setHoldings(data.portfolio)
      setTotalUsd(data.totalUsd)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load legacy balances')
      setHoldings([])
      setTotalUsd(0)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Legacy on-chain balances (all chains)</h2>
        <p className="text-ink-muted text-xs mt-1">
          Admin-only view for pre-Ethereum wallets — BNB Chain, Base, and other deposit chains. Not shown on the normal Portfolio page.
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={address}
          onChange={e => setAddress(e.target.value)}
          placeholder="0x… EVM address"
          className="flex-1 bg-surface-raised border border-hairline rounded-xl px-3 py-2 text-xs font-mono"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => { void load() }}
          className="btn-ghost border border-hairline text-sm px-4 py-2 rounded-xl disabled:opacity-40 shrink-0"
        >
          {loading ? 'Loading…' : 'Scan all chains'}
        </button>
      </div>
      {error && <p className="text-loss text-xs">{error}</p>}
      {holdings.length > 0 && (
        <div className="rounded-xl border border-hairline overflow-hidden">
          <div className="px-4 py-2 bg-surface-raised flex justify-between text-xs">
            <span className="text-ink-muted">{holdings.length} token{holdings.length === 1 ? '' : 's'} across deposit chains</span>
            <span className="text-ink-primary font-semibold tabular-nums">{formatUsd(totalUsd)}</span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-raised/60 text-ink-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Asset</th>
                <th className="px-3 py-2 font-medium">Chain</th>
                <th className="px-3 py-2 font-medium text-right">Balance</th>
                <th className="px-3 py-2 font-medium text-right">USD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {holdings.map((row, i) => (
                <tr key={`${row.chain}-${row.symbol}-${i}`}>
                  <td className="px-3 py-2 text-ink-secondary">{String(row.symbol ?? '—')}</td>
                  <td className="px-3 py-2 text-ink-muted">{chainLabel(String(row.chain ?? ''))}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-muted">
                    {formatBalance(String(row.balance ?? 0))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {row.valueUsd != null ? formatUsd(row.valueUsd) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function LegacyPendingDeposits({ defaultAddress }: { defaultAddress: string }) {
  const [actions, setActions] = useState<DepositAction[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const trimmed = defaultAddress.trim()
    if (!trimmed.startsWith('0x')) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchDepositActions(trimmed, 'all')
      setActions(data.actions.filter(a => LEGACY_DEPOSIT_SOURCE_CHAINS.has(a.sourceChain)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load legacy deposit actions')
      setActions([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (defaultAddress) void load()
  }, [defaultAddress])

  if (!defaultAddress.startsWith('0x')) return null

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Legacy bridge prompts</h2>
          <p className="text-ink-muted text-xs mt-1">
            Stale BNB Chain / Base / Solana deposits — hidden from normal Portfolio. Bridge to Ethereum from here via Export keys.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => { void load() }}
          className="btn-ghost border border-hairline text-xs px-3 py-1.5 rounded-xl disabled:opacity-40 shrink-0"
        >
          {loading ? '…' : 'Refresh'}
        </button>
      </div>
      {error && <p className="text-loss text-xs">{error}</p>}
      {actions.length === 0 && !loading && (
        <p className="text-ink-muted text-xs">No pending legacy bridge actions.</p>
      )}
      {actions.length > 0 && (
        <ul className="rounded-xl border border-hairline divide-y divide-hairline text-xs">
          {actions.map(a => (
            <li key={a.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1">
                <p className="text-ink-secondary font-medium">
                  {a.amount} {a.symbol} on {chainLabel(a.sourceChain)}
                </p>
                <p className="text-ink-muted mt-0.5">{a.message ?? `Bridge to ${chainLabel('ethereum-mainnet')}`}</p>
              </div>
              <span className="text-ink-muted capitalize shrink-0">{a.status}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const ACTIVE_CHAIN_META: Record<string, { label: string; note?: string }> = {
  'ethereum-mainnet': { label: 'Ethereum', note: 'Default — gasless AA fully working.' },
  'solana-mainnet': { label: 'Solana', note: 'SVM. Switching auto-bridges EVM balances on next unlock.' },
  'bsc-mainnet': { label: 'BNB Chain', note: 'AA bundler not provisioned by Tatum yet — withdrawals may fail.' },
}

function AppChainConfig() {
  const { activeChain, refresh } = useAppConfig()
  const [settings, setSettings] = useState<AppSettingsResponse | null>(null)
  const [selected, setSelected] = useState<string>(activeChain)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await fetchAppSettings()
      setSettings(data)
      setSelected(data.activeChain)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load settings')
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const supported = settings?.supportedChains ?? ['ethereum-mainnet', 'solana-mainnet', 'bsc-mainnet']
  const dirty = selected !== (settings?.activeChain ?? activeChain)

  async function save() {
    setSaving(true)
    setErr('')
    setMsg('')
    try {
      const updated = await setAppActiveChain(selected)
      setSettings(updated)
      setSelected(updated.activeChain)
      await refresh()
      setMsg(
        updated.previousActiveChain && updated.previousActiveChain !== updated.activeChain
          ? `Active chain is now ${chainLabel(updated.activeChain)}. Users holding funds on ${chainLabel(updated.previousActiveChain)} will be prompted to auto-bridge on next unlock.`
          : `Active chain is now ${chainLabel(updated.activeChain)}.`,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not update active chain')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-primary/30 bg-surface-card p-4">
      <div>
        <h2 className="text-lg font-semibold">App active chain</h2>
        <p className="text-ink-muted text-sm mt-1">
          The chain the whole app trades, deposits, and withdraws on. Changing it applies to
          every user immediately (no redeploy). New wallets are AA-enabled and back up both the
          EVM and Solana keys to Drive regardless of this setting.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {supported.map(chain => {
          const meta = ACTIVE_CHAIN_META[chain] ?? { label: chainLabel(chain) }
          const isSelected = selected === chain
          const isCurrent = (settings?.activeChain ?? activeChain) === chain
          return (
            <button
              key={chain}
              type="button"
              onClick={() => setSelected(chain)}
              className={`text-left rounded-xl border px-3 py-3 transition-colors ${
                isSelected ? 'border-primary bg-primary-muted/40' : 'border-hairline hover:border-primary/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink-primary">{meta.label}</span>
                {isCurrent && <span className="text-[10px] rounded bg-primary/20 text-primary px-1.5 py-0.5">live</span>}
              </div>
              {meta.note && <p className="text-ink-muted text-[11px] mt-1 leading-snug">{meta.note}</p>}
            </button>
          )
        })}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => { void save() }}
          className="bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-semibold px-4 py-2 rounded-xl text-sm"
        >
          {saving ? 'Saving…' : dirty ? `Set active chain to ${chainLabel(selected)}` : 'Saved'}
        </button>
        {settings?.activeChainChangedAt && (
          <span className="text-ink-muted text-[11px]">
            Last changed {settings.activeChainChangedAt.slice(0, 19).replace('T', ' ')} UTC
          </span>
        )}
      </div>
      {msg && <p className="text-primary text-xs">{msg}</p>}
      {err && <p className="text-loss text-xs">{err}</p>}
    </section>
  )
}

const EVM_ADDR_RE = /^0x[a-fA-F0-9]{40}$/
const SOL_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function CommissionConfig() {
  const [settings, setSettings] = useState<AppSettingsResponse | null>(null)
  const [rate, setRate] = useState('')
  const [wallet, setWallet] = useState('')
  const [walletSol, setWalletSol] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await fetchAppSettings()
      setSettings(data)
      setRate(String(data.commissionRatePct ?? 0))
      setWallet(data.commissionWallet ?? '')
      setWalletSol(data.commissionWalletSolana ?? '')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load commission settings')
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const rateNum = parseFloat(rate)
  const rateValid = Number.isFinite(rateNum) && rateNum >= 0 && rateNum <= 10
  const walletValid = wallet.trim() === '' || EVM_ADDR_RE.test(wallet.trim())
  const walletSolValid = walletSol.trim() === '' || SOL_ADDR_RE.test(walletSol.trim())
  const dirty = settings != null
    && (rateNum !== settings.commissionRatePct
      || wallet.trim() !== (settings.commissionWallet ?? '')
      || walletSol.trim() !== (settings.commissionWalletSolana ?? ''))
  const canSave = rateValid && walletValid && walletSolValid && dirty && !saving

  async function save() {
    setSaving(true)
    setErr('')
    setMsg('')
    try {
      const updated = await setAppCommission(rateNum, wallet.trim(), walletSol.trim())
      setSettings(updated)
      setRate(String(updated.commissionRatePct ?? 0))
      setWallet(updated.commissionWallet ?? '')
      setWalletSol(updated.commissionWalletSolana ?? '')
      setMsg(
        updated.commissionWallet || updated.commissionWalletSolana
          ? `Commission set to ${updated.commissionRatePct}%. Applies to every buy immediately.`
          : 'Commission disabled (no receiving wallet set).',
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not update commission')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-primary/30 bg-surface-card p-4">
      <div>
        <h2 className="text-lg font-semibold">Brokerage commission</h2>
        <p className="text-ink-muted text-sm mt-1">
          Charged on every buy as a percentage of the USDC amount, on all chains. It's inclusive —
          the total the user pays equals what they enter; the fee is transferred to your wallet
          after the trade settles. Set the wallet for the chain family you collect on (EVM covers
          Ethereum &amp; BSC; Solana is separate). Clear a wallet to disable commission on it.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
        <div>
          <label className="text-ink-muted text-xs font-medium block mb-1">Rate (%)</label>
          <input
            type="number"
            min="0"
            max="10"
            step="0.05"
            value={rate}
            onChange={e => setRate(e.target.value)}
            className="input-elegant w-full font-mono"
          />
          {!rateValid && <p className="text-loss text-[11px] mt-1">Enter 0–10%.</p>}
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-ink-muted text-xs font-medium block mb-1">EVM wallet (Ethereum &amp; BSC)</label>
            <input
              type="text"
              value={wallet}
              onChange={e => setWallet(e.target.value)}
              placeholder="0x… (leave empty to disable on EVM)"
              className="input-elegant w-full font-mono text-sm"
            />
            {!walletValid && <p className="text-loss text-[11px] mt-1">Must be a valid 0x address or empty.</p>}
          </div>
          <div>
            <label className="text-ink-muted text-xs font-medium block mb-1">Solana wallet</label>
            <input
              type="text"
              value={walletSol}
              onChange={e => setWalletSol(e.target.value)}
              placeholder="Base58 address (leave empty to disable on Solana)"
              className="input-elegant w-full font-mono text-sm"
            />
            {!walletSolValid && <p className="text-loss text-[11px] mt-1">Must be a valid Solana address or empty.</p>}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={!canSave}
          onClick={() => { void save() }}
          className="bg-primary hover:bg-primary/90 disabled:opacity-40 text-white font-semibold px-4 py-2 rounded-xl text-sm"
        >
          {saving ? 'Saving…' : dirty ? 'Save commission' : 'Saved'}
        </button>
        {settings && (
          <span className="text-ink-muted text-[11px]">
            Currently {settings.commissionRatePct}% · EVM {settings.commissionWallet ? `${settings.commissionWallet.slice(0, 8)}…` : 'off'}
            {` · SOL ${settings.commissionWalletSolana ? `${settings.commissionWalletSolana.slice(0, 6)}…` : 'off'}`}
          </span>
        )}
      </div>
      {msg && <p className="text-primary text-xs">{msg}</p>}
      {err && <p className="text-loss text-xs">{err}</p>}
    </section>
  )
}

const ACTIVITY_FILTERS: { key: string; label: string }[] = [
  { key: '', label: 'All' },
  { key: 'commission', label: 'Commissions' },
  { key: 'buy', label: 'Buys' },
  { key: 'sell', label: 'Sells' },
]

function shortAddress(addr: string): string {
  return addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr
}

function AdminActivity() {
  const [data, setData] = useState<AdminActivityResponse | null>(null)
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  const load = useCallback(async (type: string) => {
    setLoading(true)
    setErr('')
    try {
      setData(await fetchAdminActivity(type || undefined))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load activity')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load(filter) }, [load, filter])

  const totalCommission = (data?.commissionSummary ?? [])
    .reduce((sum, r) => sum + parseFloat(r.totalUsd || '0'), 0)

  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="stat-card">
          <p className="text-ink-muted text-xs">Total commission collected</p>
          <p className="text-ink-primary text-2xl font-semibold mt-1">${totalCommission.toFixed(2)}</p>
        </div>
        {(data?.commissionSummary ?? []).slice(0, 2).map(r => (
          <div key={r.chain} className="stat-card">
            <p className="text-ink-muted text-xs">{chainLabel(r.chain)} · {r.count} fee(s)</p>
            <p className="text-ink-primary text-2xl font-semibold mt-1">${parseFloat(r.totalUsd || '0').toFixed(2)}</p>
          </div>
        ))}
      </section>

      <div className="flex items-center gap-2 flex-wrap">
        {ACTIVITY_FILTERS.map(f => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`text-sm px-3 py-1.5 rounded-lg border transition-colors ${
              filter === f.key
                ? 'border-primary bg-primary-muted/40 text-primary'
                : 'border-hairline text-ink-muted hover:text-ink-primary'
            }`}
          >
            {f.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => { void load(filter) }}
          className="text-sm px-3 py-1.5 rounded-lg border border-hairline text-ink-muted hover:text-ink-primary ml-auto"
        >
          Refresh
        </button>
      </div>

      {err && <p className="text-loss text-sm">{err}</p>}

      <div className="card overflow-hidden">
        {loading ? (
          <div className="px-4 py-10 text-center text-ink-muted text-sm">Loading…</div>
        ) : (data?.events.length ?? 0) === 0 ? (
          <div className="px-4 py-10 text-center text-ink-muted text-sm">No activity recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-ink-muted text-left border-b border-hairline">
                  <th className="px-3 py-2 font-medium">When</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Asset</th>
                  <th className="px-3 py-2 font-medium">Wallet</th>
                  <th className="px-3 py-2 font-medium">Chain</th>
                  <th className="px-3 py-2 font-medium text-right">USD</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Tx</th>
                </tr>
              </thead>
              <tbody>
                {data!.events.map(e => (
                  <tr key={e.id} className="border-b border-hairline last:border-0">
                    <td className="px-3 py-2 text-ink-muted whitespace-nowrap">{e.createdAt.slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-3 py-2 capitalize">{e.type}</td>
                    <td className="px-3 py-2">{e.symbol ?? '—'}</td>
                    <td className="px-3 py-2 font-mono text-xs">{shortAddress(e.walletAddress)}</td>
                    <td className="px-3 py-2 text-ink-muted">{chainLabel(e.chain)}</td>
                    <td className="px-3 py-2 text-right">{e.usdValue ? `$${parseFloat(e.usdValue).toFixed(2)}` : '—'}</td>
                    <td className="px-3 py-2">
                      <span className={
                        e.status === 'confirmed' ? 'text-gain'
                          : e.status === 'failed' ? 'text-loss' : 'text-warning'
                      }>{e.status}</span>
                    </td>
                    <td className="px-3 py-2">
                      {e.txHash && e.txHash.startsWith('0x')
                        ? <a href={explorerTxUrl(e.chain, e.txHash)} target="_blank" rel="noopener noreferrer" className="text-primary font-mono text-xs hover:underline">{e.txHash.slice(0, 8)}…</a>
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

export default function AdminVaultPage() {
  const { user, googleAccessToken, storeGoogleAccessToken, walletBackup, wallets } = useAuth()
  const [tab, setTab] = useState<'overview' | 'activity'>('overview')
  const { isAdmin, loading: adminLoading } = useAdmin()
  const [accessToken, setAccessToken] = useState<string | null>(googleAccessToken)
  const [exportOpen, setExportOpen] = useState(false)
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

  useEffect(() => {
    setAccessToken(googleAccessToken)
  }, [googleAccessToken])

  const reconnectDrive = useGoogleLogin({
    onSuccess: tokenResponse => {
      storeGoogleAccessToken(tokenResponse.access_token)
      setAccessToken(tokenResponse.access_token)
      setStatus('Google Drive access restored.')
    },
    scope: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/drive.appdata',
    ].join(' '),
  })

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
        setError('You revoked your own admin access. Reload the page to continue.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  if (!user) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6">
        <p className="text-ink-muted text-sm">Sign in to use the app.</p>
      </div>
    )
  }

  if (adminLoading) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6">
        <p className="text-ink-muted text-sm">Checking admin access…</p>
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6">
        <div className="card p-6 max-w-md space-y-3">
          <h1 className="text-xl font-bold font-display">Admin access required</h1>
          <p className="text-ink-muted text-sm">
            {user.email} is not an admin. Ask an existing admin to grant access.
          </p>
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
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-display">Admin wallet vault</h1>
          <p className="text-ink-muted text-sm mt-1">
            Signed in as <span className="text-ink-secondary">{user.email}</span>
          </p>
        </div>
        <button type="button" onClick={() => { void refreshAll() }} className="btn-ghost border border-hairline text-sm px-3 py-2 rounded-xl">
          Refresh
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-hairline">
        {(['overview', 'activity'] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium capitalize border-b-2 -mb-px transition-colors ${
              tab === t
                ? 'border-primary text-ink-primary'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'activity' && <AdminActivity />}

      {tab === 'overview' && (
      <>
      <AppChainConfig />

      <CommissionConfig />

      {!accessToken && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-secondary">
            Reconnect Google Drive to list or import wallet backups.
          </p>
          <button
            type="button"
            onClick={() => reconnectDrive()}
            className="text-sm font-medium px-3 py-2 rounded-xl bg-primary text-white hover:bg-primary/90"
          >
            Connect Drive
          </button>
        </div>
      )}

      <section className="rounded-xl border border-amber-500/30 bg-surface-card p-4 space-y-3">
        <h2 className="text-lg font-semibold">Export private key</h2>
        <p className="text-ink-muted text-sm">
          Reconstruct MPC keys for your signed-in wallet. Admin-only — use for rescue, migration, or support.
        </p>
        {walletBackup?.clientId ? (
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="text-sm font-medium px-4 py-2 rounded-xl border border-amber-500/30 text-amber-200/90 hover:bg-amber-500/10 transition-colors"
          >
            Export key
          </button>
        ) : (
          <p className="text-ink-muted text-xs">
            Unlock your wallet in the app first (complete the password step on sign-in).
          </p>
        )}
      </section>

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
          placeholder="Paste Drive backup JSON"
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

      <LegacyOnChainBalances defaultAddress={getEvmAddress(wallets) ?? ''} />

      <LegacyPendingDeposits defaultAddress={getEvmAddress(wallets) ?? ''} />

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
      </>
      )}

      {exportOpen && (
        <ExportKeyModal onClose={() => setExportOpen(false)} />
      )}
    </div>
  )
}
