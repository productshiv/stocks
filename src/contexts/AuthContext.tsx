import {
  createContext, useContext, useState, useCallback, useEffect, useRef,
  type ReactNode, type Dispatch, type SetStateAction,
} from 'react'
import { GoogleOAuthProvider, useGoogleLogin } from '@react-oauth/google'
import { encrypt, decrypt } from '../lib/crypto'
import { readJsonResponse } from '../lib/api'
import {
  fetchDriveBackup, saveDriveBackup, listDriveBackups, fetchDriveBackupById, DRIVE_BACKUP_NAME,
} from '../lib/drive'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface GoogleUser {
  sub: string
  email: string
  name: string
  picture: string
}

export interface ProvisionedWallet {
  address: string
  chain: string
  label: string
  symbol: string
}

// What we store encrypted in Google Drive
interface DriveBackup {
  version: 1
  clientId: string
  encryptedShares: {
    secp256k1?: { iv: string; salt: string; data: string }
    ed25519?:   { iv: string; salt: string; data: string }
  }
  /** Backup shares for key eject — separate from signing shares. */
  encryptedBackupShares?: {
    secp256k1?: { iv: string; salt: string; data: string }
    ed25519?:   { iv: string; salt: string; data: string }
  }
  // Addresses are not sensitive — stored plaintext
  wallets: ProvisionedWallet[]
  createdAt: string
}

export type WalletStatus =
  | 'idle'            // not signed in
  | 'checking'        // fetching Drive backup
  | 'needs-create'    // new user — show create-password modal
  | 'needs-restore'   // returning user — show enter-password modal
  | 'needs-recreate'  // legacy wallet — must provision AA-enabled wallet
  | 'provisioning'    // calling Tatum + encrypting + saving Drive
  | 'restoring'       // decrypting from Drive
  | 'ready'           // wallet unlocked

/** A restorable wallet backup found in Google Drive (current or archived). */
export interface WalletChoice {
  fileId: string
  clientId: string
  evmAddress: string | null
  solanaAddress: string | null
  createdAt: string | null
  modifiedTime: string | null
  isCurrent: boolean
}

export interface AuthState {
  user: GoogleUser | null
  wallets: ProvisionedWallet[]
  walletBackup: WalletBackupRef | null
  walletStatus: WalletStatus
  walletError: string
  /** True when this device holds an older wallet than the user's latest upgrade. */
  staleWalletActive: boolean
  /** All wallet backups in Drive — shown when more than one exists so the user can pick. */
  walletChoices: WalletChoice[]
  /** clientId of the backup currently selected for restore (highlight in the picker). */
  selectedClientId: string | null
  /** Select a different Drive backup to restore (by file id). */
  chooseWallet: (fileId: string) => Promise<void>
  /** Save the currently-unlocked wallet to Google Drive as the current backup. */
  backupCurrentWallet: () => Promise<void>
  backupStatus: 'idle' | 'saving' | 'done' | 'error'
  backupError: string
  /** True when the unlocked wallet is confirmed as the current Google Drive backup. */
  walletIsBackedUp: boolean
  loading: boolean
  /** Google OAuth access token (session) — for Drive backup in admin. */
  googleAccessToken: string | null
  storeGoogleAccessToken: (token: string | null) => void
  signIn: () => void
  signOut: () => void
  // Called by PasswordModal
  createWallet: (password: string) => Promise<void>
  restoreWallet: (password: string) => Promise<void>
  deferWalletUpgrade: () => void
  setWalletError: Dispatch<SetStateAction<string>>
}

// ── Context ───────────────────────────────────────────────────────────────────

const AuthContext = createContext<AuthState>({
  user: null, wallets: [], walletBackup: null, walletStatus: 'idle', walletError: '',
  staleWalletActive: false,
  walletChoices: [], selectedClientId: null, chooseWallet: async () => {},
  backupCurrentWallet: async () => {}, backupStatus: 'idle', backupError: '',
  walletIsBackedUp: false,
  loading: false, googleAccessToken: null, storeGoogleAccessToken: () => {},
  signIn: () => {}, signOut: () => {},
  createWallet: async () => {}, restoreWallet: async () => {}, deferWalletUpgrade: () => {},
  setWalletError: () => {},
})

export const useAuth = () => useContext(AuthContext)

const USER_KEY = 'tatum_auth_user'
const WALLETS_KEY = 'tatum_wallets_unlocked'
const BACKUP_KEY = 'tatum_wallet_backup'
const AA_VERIFIED_CLIENT_KEY = 'tatum_aa_verified_client'
// clientId that is confirmed saved as the current Drive backup (tatum_wallet_v1.json).
// Lets us hide the "Back up wallet" prompt once a wallet is known to be backed up.
const BACKED_UP_CLIENT_KEY = 'tatum_wallet_backed_up_client'
const GOOGLE_ACCESS_TOKEN_KEY = 'tatum_google_access_token'
/**
 * Bump when existing users must see the upgrade modal. v3 = multi-chain AA upgrade
 * (fresh AA wallet, both EVM secp256k1 + Solana ed25519 shares backed up to Drive).
 * Non-destructive: previous Drive backups are kept as timestamped files.
 */
const WALLET_GATE_VERSION = 3
const WALLET_GATE_KEY = 'tatum_wallet_gate_v'

function hasPassedWalletGate(): boolean {
  return localStorage.getItem(WALLET_GATE_KEY) === String(WALLET_GATE_VERSION)
}

function markWalletGatePassed(): void {
  localStorage.setItem(WALLET_GATE_KEY, String(WALLET_GATE_VERSION))
}

function resolveInitialWalletStatus(): WalletStatus {
  try {
    const user = JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as GoogleUser | null
    const wallets = JSON.parse(localStorage.getItem(WALLETS_KEY) ?? 'null') as ProvisionedWallet[] ?? []
    if (!user) return 'idle'
    if (wallets.length === 0) return 'checking'
    if (!hasPassedWalletGate()) return 'needs-recreate'
    return 'ready'
  } catch {
    return 'idle'
  }
}

export interface WalletBackupRef {
  clientId: string
  encryptedShares: DriveBackup['encryptedShares']
  encryptedBackupShares?: DriveBackup['encryptedBackupShares']
}

// ── EVM chain list provisioned per wallet ─────────────────────────────────────

const PROVISIONED_EVM: Pick<ProvisionedWallet, 'chain' | 'label' | 'symbol'>[] = [
  { chain: 'bsc-mainnet',      label: 'BNB Chain', symbol: 'BNB' },
  { chain: 'ethereum-mainnet', label: 'Ethereum',  symbol: 'ETH' },
  { chain: 'base-mainnet',     label: 'Base',      symbol: 'ETH' },
  { chain: 'polygon-mainnet',  label: 'Polygon',  symbol: 'POL' },
  { chain: 'arb-one-mainnet',  label: 'Arbitrum', symbol: 'ETH' },
  { chain: 'monad-mainnet',    label: 'Monad',    symbol: 'MON' },
]

function loadWalletBackup(): WalletBackupRef | null {
  try {
    return JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null') as WalletBackupRef | null
  } catch {
    return null
  }
}

function saveWalletBackup(backup: WalletBackupRef) {
  localStorage.setItem(BACKUP_KEY, JSON.stringify(backup))
}

function buildWalletsFromAddresses(addresses: Record<string, string>): ProvisionedWallet[] {
  const evmAddress =
    addresses['ethereum-mainnet']
    ?? Object.entries(addresses).find(([k, v]) => k !== 'solana-mainnet' && v.startsWith('0x'))?.[1]
    ?? '0x0'

  const wallets: ProvisionedWallet[] = PROVISIONED_EVM.map(c => ({ ...c, address: evmAddress }))

  const sol = addresses['solana-mainnet']
  if (sol) {
    wallets.push({ chain: 'solana-mainnet', label: 'Solana', symbol: 'SOL', address: sol })
  }

  return wallets
}

function walletsToAddresses(wallets: ProvisionedWallet[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const w of wallets) out[w.chain] = w.address
  return out
}

/**
 * Ensure the single MPC EVM address is present for every provisioned EVM chain
 * (Ethereum, BNB Chain, Base, …) plus Solana. Older backups only stored a subset
 * of chains (e.g. bsc-mainnet + solana), which left the app unable to query the
 * same 0x address on the active chain — showing an empty portfolio / "BSC wallet".
 * Re-deriving from addresses backfills the missing chains without changing the address.
 */
function normalizeWallets(wallets: ProvisionedWallet[]): ProvisionedWallet[] {
  if (wallets.length === 0) return wallets
  const hasEvm = wallets.some(w => w.chain !== 'solana-mainnet' && w.address?.startsWith('0x'))
  if (!hasEvm) return wallets
  return buildWalletsFromAddresses(walletsToAddresses(wallets))
}

function evmFromAddresses(addresses: Record<string, string>): string | null {
  return addresses['ethereum-mainnet']
    ?? Object.entries(addresses).find(([k, v]) => k !== 'solana-mainnet' && v.startsWith('0x'))?.[1]
    ?? null
}

/**
 * Load every wallet backup in Drive (current + archived) with its addresses so the user
 * can pick the right one. Returns the current backup's JSON separately as the default.
 */
async function loadWalletChoices(
  token: string,
): Promise<{ choices: WalletChoice[]; currentJson: string | null }> {
  const files = await listDriveBackups(token)
  const choices: WalletChoice[] = []
  let currentJson: string | null = null
  for (const f of files) {
    try {
      const json = await fetchDriveBackupById(token, f.id)
      const parsed = JSON.parse(json) as DriveBackup
      const addrs = walletsToAddresses(parsed.wallets ?? [])
      const isCurrent = f.name === DRIVE_BACKUP_NAME
      if (isCurrent) currentJson = json
      choices.push({
        fileId: f.id,
        clientId: parsed.clientId,
        evmAddress: evmFromAddresses(addrs),
        solanaAddress: addrs['solana-mainnet'] ?? null,
        createdAt: parsed.createdAt ?? null,
        modifiedTime: f.modifiedTime,
        isCurrent,
      })
    } catch {
      // Skip corrupt/unreadable backup files
    }
  }
  // De-dupe wallets that share the same clientId (keep the current one / newest).
  const byClient = new Map<string, WalletChoice>()
  for (const c of choices) {
    const existing = byClient.get(c.clientId)
    if (!existing || c.isCurrent) byClient.set(c.clientId, c)
  }
  return { choices: [...byClient.values()], currentJson }
}

// ── Inner provider (with Google OAuth token available) ────────────────────────

function AuthProviderInner({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<GoogleUser | null>(() => {
    try { return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as GoogleUser | null }
    catch { return null }
  })
  const [wallets, setWallets] = useState<ProvisionedWallet[]>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(WALLETS_KEY) ?? 'null') as ProvisionedWallet[] ?? []
      return normalizeWallets(cached)
    }
    catch { return [] }
  })
  const [walletStatus, setWalletStatus] = useState<WalletStatus>(resolveInitialWalletStatus)
  const [walletError, setWalletError] = useState('')
  const [walletBackup, setWalletBackup] = useState<WalletBackupRef | null>(loadWalletBackup)
  const [staleWalletActive, setStaleWalletActive] = useState(false)
  const [walletChoices, setWalletChoices] = useState<WalletChoice[]>([])
  // When the user restores a backup that isn't the current one, promote it to current
  // Drive file after restore so every device converges on it.
  const [promoteAfterRestore, setPromoteAfterRestore] = useState(false)
  const [backupStatus, setBackupStatus] = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  const [backupError, setBackupError] = useState('')
  // clientId last confirmed as the current Drive backup — persisted so the "Back up
  // wallet" prompt stays hidden across reloads once a wallet is known to be backed up.
  const [backedUpClient, setBackedUpClient] = useState<string | null>(
    () => localStorage.getItem(BACKED_UP_CLIENT_KEY),
  )
  const markBackedUp = useCallback((clientId: string) => {
    localStorage.setItem(BACKED_UP_CLIENT_KEY, clientId)
    setBackedUpClient(clientId)
  }, [])
  const [loading, setLoading] = useState(false)
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(
    () => sessionStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY),
  )

  const storeGoogleAccessToken = useCallback((token: string | null) => {
    if (token) sessionStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, token)
    else sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY)
    setGoogleAccessToken(token)
  }, [])

  // Stored across the sign-in session — needed to hit Drive API later
  const [accessToken, setAccessToken] = useState<string | null>(null)
  // Raw Drive backup (loaded during checking phase)
  const [pendingBackup, setPendingBackup] = useState<DriveBackup | null>(null)

  const walletIsBackedUp = !!walletBackup && backedUpClient === walletBackup.clientId

  // Self-heal: if we don't yet know this wallet is backed up but have a valid Drive
  // token, verify against the current Drive file. Confirms wallets backed up in a
  // prior session (before this flag existed) without requiring another manual backup.
  const verifiedBackupRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const driveToken = accessToken ?? googleAccessToken
    if (!walletBackup || walletIsBackedUp || !driveToken) return
    const key = `${walletBackup.clientId}:${driveToken.slice(-8)}`
    if (verifiedBackupRef.current.has(key)) return
    verifiedBackupRef.current.add(key)
    let cancelled = false
    void (async () => {
      try {
        const json = await fetchDriveBackup(driveToken)
        if (cancelled || !json) return
        const parsed = JSON.parse(json) as DriveBackup
        if (parsed.clientId === walletBackup.clientId) markBackedUp(walletBackup.clientId)
      } catch {
        // Token expired or Drive unreachable — leave the backup prompt visible.
      }
    })()
    return () => { cancelled = true }
  }, [walletBackup, walletIsBackedUp, accessToken, googleAccessToken, markBackedUp])

  // Repair the persisted wallet cache once on mount (older backups missed chains).
  useEffect(() => {
    if (wallets.length > 0) localStorage.setItem(WALLETS_KEY, JSON.stringify(wallets))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Detect a stale wallet: if the user's canonical (last created/upgraded) wallet on the
  // server differs from the one this device holds, prompt a non-destructive reconnect.
  useEffect(() => {
    if (walletStatus !== 'ready' || !walletBackup?.clientId || !user?.sub) {
      setStaleWalletActive(false)
      return
    }
    let cancelled = false
    void fetch(`/api/wallet/active?userId=${encodeURIComponent(user.sub)}`)
      .then(res => (res.ok ? res.json() : null))
      .then((data: { clientId?: string | null } | null) => {
        if (cancelled || !data?.clientId) return
        setStaleWalletActive(data.clientId !== walletBackup.clientId)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [walletStatus, walletBackup?.clientId, user?.sub])

  // Re-link existing local wallets to Tatum custodian after server restart / deploy
  useEffect(() => {
    if (walletStatus !== 'ready' || !walletBackup?.clientId) return
    void fetch('/api/wallet/rehydrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: walletBackup.clientId,
        userId: user?.sub,
        addresses: wallets.length > 0 ? walletsToAddresses(wallets) : undefined,
      }),
    }).catch(() => {})
  }, [walletStatus, walletBackup?.clientId, user?.sub, wallets])

  // Legacy wallets (pre–gasless) must be re-provisioned with account abstraction.
  useEffect(() => {
    if (walletStatus !== 'ready' || !walletBackup?.clientId) return
    let cancelled = false
    void fetch(`/api/wallet/aa-check?clientId=${encodeURIComponent(walletBackup.clientId)}`)
      .then(res => readJsonResponse<{
        needsRecreate?: boolean
        isAccountAbstracted?: boolean
        uncertain?: boolean
      }>(res, '/api/wallet/aa-check'))
      .then(data => {
        if (cancelled) return
        if (data.uncertain) return
        if (data.isAccountAbstracted) {
          localStorage.setItem(AA_VERIFIED_CLIENT_KEY, walletBackup.clientId)
          // Bootstrap the canonical-wallet pointer: an AA-verified wallet is the upgraded
          // one, so stamp it active. Legacy (non-AA) wallets never reach here, so this
          // elects the upgraded wallet without flip-flopping between devices.
          if (user?.sub) {
            void fetch('/api/wallet/activate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ clientId: walletBackup.clientId, userId: user.sub }),
            }).catch(() => {})
          }
          return
        }
        if (data.needsRecreate) {
          localStorage.removeItem(AA_VERIFIED_CLIENT_KEY)
          markWalletGatePassed()
          setWalletStatus('needs-recreate')
          setWalletError(
            'Your wallet predates gasless mode (account abstraction). Upgrade to trade on Ethereum — export or withdraw funds from your old address first.',
          )
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [walletStatus, walletBackup?.clientId, user?.sub])

  // Ethereum pivot: prompt returning users who still have a cached session.
  useEffect(() => {
    if (walletStatus !== 'needs-recreate' || walletError) return
    if (!hasPassedWalletGate()) {
      setWalletError(
        'We\'ve upgraded to gasless multi-chain wallets (Ethereum, Solana & BNB Chain). '
        + 'Upgrade now for a fresh account-abstraction wallet backed up to your Google Drive, '
        + 'or keep your current wallet if funds are already there.',
      )
    }
  }, [walletStatus, walletError])

  // ── Google sign-in callback ────────────────────────────────────────────────
  const handleGoogleSuccess = useCallback(async (tokenResponse: { access_token: string }) => {
    setLoading(true)
    setWalletError('')
    try {
      // 1. Fetch user profile
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
      })
      const profile = await profileRes.json() as GoogleUser

      setUser(profile)
      localStorage.setItem(USER_KEY, JSON.stringify(profile))
      storeGoogleAccessToken(tokenResponse.access_token)
      setAccessToken(tokenResponse.access_token)

      // 2. Enumerate all Drive wallet backups (current + archived) so the user can pick.
      setWalletStatus('checking')
      // Auto-select the current wallet: fetch the current Drive backup directly (fast path).
      // Only if there is no current file do we enumerate and fall back to the newest
      // archived backup. No wallet-picker is shown — the user always gets their canonical wallet.
      let backupJson: string | null = null
      try {
        backupJson = await fetchDriveBackup(tokenResponse.access_token)
      } catch {
        // Drive may not be accessible (scope not granted or offline).
      }
      if (!backupJson) {
        try {
          const loaded = await loadWalletChoices(tokenResponse.access_token)
          if (loaded.choices.length > 0) {
            const newest = [...loaded.choices].sort(
              (a, b) => (b.modifiedTime ?? '').localeCompare(a.modifiedTime ?? ''),
            )[0]
            backupJson = await fetchDriveBackupById(tokenResponse.access_token, newest.fileId)
          }
        } catch {
          // No backups reachable — treat as new user below.
        }
      }
      setPromoteAfterRestore(false)

      if (backupJson) {
        let backup: DriveBackup
        try {
          backup = JSON.parse(backupJson) as DriveBackup
        } catch {
          setWalletError('Google Drive backup is corrupted — create a new wallet or restore from another backup.')
          setWalletStatus('needs-create')
          return
        }
        setPendingBackup(backup)
        // Drive already holds this wallet — remember so the portfolio banner stays hidden
        // across reloads even when the OAuth token later expires.
        const localRef = loadWalletBackup()
        if (localRef?.clientId === backup.clientId) {
          markBackedUp(backup.clientId)
        }
        setWalletStatus('needs-restore')
      } else {
        setWalletStatus('needs-create')
      }
    } catch {
      setWalletError('Sign-in failed. Please try again.')
      setWalletStatus('idle')
    } finally {
      setLoading(false)
    }
  }, [storeGoogleAccessToken, markBackedUp])

  const googleLogin = useGoogleLogin({
    onSuccess: handleGoogleSuccess,
    scope: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/drive.appdata',
    ].join(' '),
  })

  const signIn = useCallback(() => { googleLogin() }, [googleLogin])

  const deferWalletUpgrade = useCallback(() => {
    markWalletGatePassed()
    setWalletStatus('ready')
    setWalletError('')
  }, [])

  // Select a different Drive backup to restore. Loads its shares as the pending backup
  // and flags it for promotion to "current" after a successful restore.
  const chooseWallet = useCallback(async (fileId: string) => {
    if (!accessToken) return
    setWalletError('')
    try {
      const json = await fetchDriveBackupById(accessToken, fileId)
      const parsed = JSON.parse(json) as DriveBackup
      setPendingBackup(parsed)
      const chosen = walletChoices.find(c => c.fileId === fileId)
      setPromoteAfterRestore(chosen ? !chosen.isCurrent : true)
      setWalletStatus('needs-restore')
    } catch {
      setWalletError('Could not load that wallet backup — try another.')
    }
  }, [accessToken, walletChoices])

  // Write the currently-unlocked wallet (from local encrypted shares) to Drive as the
  // current backup. Used on the device that holds the funded wallet so it becomes the
  // canonical backup other devices restore. Requires a valid Drive token.
  const runDriveBackup = useCallback(async (token: string) => {
    if (!walletBackup || wallets.length === 0) {
      throw new Error('No unlocked wallet to back up')
    }
    const backup: DriveBackup = {
      version: 1,
      clientId: walletBackup.clientId,
      encryptedShares: walletBackup.encryptedShares,
      encryptedBackupShares: walletBackup.encryptedBackupShares,
      wallets: normalizeWallets(wallets),
      createdAt: new Date().toISOString(),
    }
    await saveDriveBackup(token, JSON.stringify(backup))
    markBackedUp(walletBackup.clientId)
    if (user?.sub) {
      await fetch('/api/wallet/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: walletBackup.clientId, userId: user.sub }),
      }).catch(() => {})
    }
  }, [walletBackup, wallets, user?.sub, markBackedUp])

  // Fresh Google token flow used only for backup (does NOT trigger a restore).
  const backupLogin = useGoogleLogin({
    scope: [
      'openid', 'profile', 'email',
      'https://www.googleapis.com/auth/drive.appdata',
    ].join(' '),
    onSuccess: async (tokenResponse: { access_token: string }) => {
      storeGoogleAccessToken(tokenResponse.access_token)
      setAccessToken(tokenResponse.access_token)
      try {
        setBackupStatus('saving')
        await runDriveBackup(tokenResponse.access_token)
        setBackupStatus('done')
        setStaleWalletActive(false)
      } catch (err) {
        setBackupError(err instanceof Error ? err.message : 'Backup failed')
        setBackupStatus('error')
      }
    },
    onError: () => {
      setBackupError('Google authorization was cancelled')
      setBackupStatus('error')
    },
  })

  const backupCurrentWallet = useCallback(async () => {
    setBackupError('')
    if (!walletBackup || wallets.length === 0) {
      setBackupError('No unlocked wallet to back up')
      setBackupStatus('error')
      return
    }
    const token = accessToken ?? googleAccessToken
    if (token) {
      try {
        setBackupStatus('saving')
        await runDriveBackup(token)
        setBackupStatus('done')
        setStaleWalletActive(false)
        return
      } catch {
        // Token likely expired — fall back to a fresh Google authorization.
      }
    }
    backupLogin()
  }, [walletBackup, wallets, accessToken, googleAccessToken, runDriveBackup, backupLogin])

  const signOut = useCallback(() => {
    setUser(null)
    setWallets([])
    setWalletStatus('idle')
    setWalletError('')
    setAccessToken(null)
    storeGoogleAccessToken(null)
    setPendingBackup(null)
    setWalletBackup(null)
    setWalletChoices([])
    setPromoteAfterRestore(false)
    setStaleWalletActive(false)
    setBackedUpClient(null)
    setBackupStatus('idle')
    setBackupError('')
    localStorage.removeItem(USER_KEY)
    localStorage.removeItem(WALLETS_KEY)
    localStorage.removeItem(BACKUP_KEY)
    localStorage.removeItem(AA_VERIFIED_CLIENT_KEY)
    localStorage.removeItem(BACKED_UP_CLIENT_KEY)
  }, [storeGoogleAccessToken])

  // ── Create new wallet (new user) ──────────────────────────────────────────
  const createWallet = useCallback(async (password: string) => {
    setWalletStatus('provisioning')
    setWalletError('')
    try {
      // 1. Call backend to provision Tatum MPC wallet
      const provRes = await fetch('/api/wallet/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user?.sub }),
      })
      const prov = await readJsonResponse<{
        clientId: string
        secp256k1Share: string | null
        ed25519Share: string | null
        secp256k1BackupShare?: string | null
        ed25519BackupShare?: string | null
        addresses: Record<string, string>
        isAccountAbstracted?: boolean
        error?: string
      }>(provRes, '/api/wallet/provision')
      if (prov.isAccountAbstracted === false) {
        throw new Error('Wallet was not created with gasless mode — try again or contact support')
      }
      if (!prov.secp256k1BackupShare || !prov.ed25519BackupShare) {
        throw new Error('Wallet backup failed — please try again')
      }

      // Derive wallet list from all provisioned addresses (EVM + Solana)
      const provisioned = buildWalletsFromAddresses(prov.addresses ?? {})

      // 2. Encrypt the MPC shares with the user's password
      const [encSecp, encEd, encSecpBackup, encEdBackup] = await Promise.all([
        prov.secp256k1Share ? encrypt(prov.secp256k1Share, password) : Promise.resolve(undefined),
        prov.ed25519Share   ? encrypt(prov.ed25519Share,   password) : Promise.resolve(undefined),
        prov.secp256k1BackupShare ? encrypt(prov.secp256k1BackupShare, password) : Promise.resolve(undefined),
        prov.ed25519BackupShare   ? encrypt(prov.ed25519BackupShare,   password) : Promise.resolve(undefined),
      ])

      // 3. Build Drive backup payload
      const backup: DriveBackup = {
        version: 1,
        clientId: prov.clientId,
        encryptedShares: {
          ...(encSecp ? { secp256k1: encSecp } : {}),
          ...(encEd   ? { ed25519:   encEd   } : {}),
        },
        encryptedBackupShares: {
          ...(encSecpBackup ? { secp256k1: encSecpBackup } : {}),
          ...(encEdBackup   ? { ed25519:   encEdBackup   } : {}),
        },
        wallets: provisioned,
        createdAt: new Date().toISOString(),
      }

      // 4. Save to Google Drive. Prefer the session token, but fall back to the
      // persisted googleAccessToken — during an upgrade from a cached session the
      // in-memory accessToken is null, which previously caused the backup to be
      // silently skipped (wallet existed on Tatum + locally but never in Drive).
      const driveToken = accessToken ?? googleAccessToken
      let driveSaved = false
      if (driveToken) {
        try {
          await saveDriveBackup(driveToken, JSON.stringify(backup))
          driveSaved = true
        } catch (err) {
          console.warn('[wallet] Drive backup save failed during create:', err)
        }
      }

      // 5. Confirm shares stored with Tatum backend — returns real addresses
      let finalWallets = provisioned
      try {
        const confirmRes = await fetch('/api/wallet/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: prov.clientId,
            userId: user?.sub,
            encryptedBackupShares: backup.encryptedBackupShares,
          }),
        })
        const confirmData = await readJsonResponse<{ addresses?: Record<string, string> }>(
          confirmRes,
          '/api/wallet/confirm',
        )
        if (confirmData.addresses && Object.keys(confirmData.addresses).length > 0) {
          finalWallets = buildWalletsFromAddresses(confirmData.addresses)
          // Update backup in Drive with real addresses
          if (driveToken) {
            backup.wallets = finalWallets
            try {
              await saveDriveBackup(driveToken, JSON.stringify(backup))
              driveSaved = true
            } catch (err) {
              console.warn('[wallet] Drive backup re-save failed during create:', err)
            }
          }
        }
      } catch {
        // Non-fatal — use provisional addresses
      }

      // 6. Update local state
      setWallets(finalWallets)
      localStorage.setItem(WALLETS_KEY, JSON.stringify(finalWallets))
      const backupRef: WalletBackupRef = {
        clientId: prov.clientId,
        encryptedShares: backup.encryptedShares,
        encryptedBackupShares: backup.encryptedBackupShares,
      }
      saveWalletBackup(backupRef)
      setWalletBackup(backupRef)
      localStorage.setItem(AA_VERIFIED_CLIENT_KEY, prov.clientId)
      markWalletGatePassed()
      setPendingBackup(backup)
      // Surface backup state so the "Back up wallet" card can prompt a manual save if
      // Drive was unreachable during creation (rather than silently leaving no backup).
      if (driveSaved) {
        setBackupStatus('done')
        markBackedUp(prov.clientId)
      } else {
        setBackupStatus('error')
        setBackupError('Couldn\'t reach Google Drive — open Portfolio and tap "Back up wallet" to secure your wallet.')
      }
      setWalletStatus('ready')
      setWalletError('')
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet creation failed')
      setWalletStatus(pendingBackup ? 'needs-recreate' : 'needs-create')
    }
  }, [accessToken, googleAccessToken, user?.sub, pendingBackup, markBackedUp])

  // ── Restore existing wallet (returning user) ──────────────────────────────
  const restoreWallet = useCallback(async (password: string) => {
    if (!pendingBackup) { setWalletError('No backup found'); return }
    setWalletStatus('restoring')
    setWalletError('')
    try {
      // Attempt to decrypt one of the shares to validate the password
      if (pendingBackup.encryptedShares.secp256k1) {
        await decrypt(pendingBackup.encryptedShares.secp256k1, password)
      } else if (pendingBackup.encryptedShares.ed25519) {
        await decrypt(pendingBackup.encryptedShares.ed25519, password)
      }
      // If decryption succeeded, password is correct — restore wallets.
      // Normalize so the EVM address covers all provisioned chains (older backups
      // only stored bsc-mainnet + solana, hiding the Ethereum balance).
      const provisioned = normalizeWallets(pendingBackup.wallets)
      setWallets(provisioned)
      localStorage.setItem(WALLETS_KEY, JSON.stringify(provisioned))
      const backupRef: WalletBackupRef = {
        clientId: pendingBackup.clientId,
        encryptedShares: pendingBackup.encryptedShares,
        encryptedBackupShares: pendingBackup.encryptedBackupShares,
      }
      saveWalletBackup(backupRef)
      setWalletBackup(backupRef)
      setWalletError('')
      setStaleWalletActive(false)
      // Restored from a Drive backup — treat as backed up (don't wait on a separate verify pass).
      markBackedUp(pendingBackup.clientId)

      // If the user picked an archived backup, promote it to the current Drive file so
      // every device converges on this wallet from now on (older current is archived).
      if (promoteAfterRestore && accessToken) {
        try {
          await saveDriveBackup(accessToken, JSON.stringify(pendingBackup))
          markBackedUp(pendingBackup.clientId)
        } catch {
          // Non-fatal — restore still succeeds locally for this device.
        }
        setPromoteAfterRestore(false)
      }
      // Normal restore already marked backed up above; promote path re-confirms after rewrite.

      // Mark this wallet active server-side so other devices on a stale cached wallet
      // get flagged and can reconnect to it.
      if (user?.sub) {
        void fetch('/api/wallet/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: pendingBackup.clientId, userId: user.sub }),
        }).catch(() => {})
      }

      let aaNeedsRecreate = false
      try {
        const aaRes = await fetch(
          `/api/wallet/aa-check?clientId=${encodeURIComponent(pendingBackup.clientId)}`,
        )
        const aaData = await readJsonResponse<{
          needsRecreate?: boolean
          isAccountAbstracted?: boolean
        }>(aaRes, '/api/wallet/aa-check')
        if (aaData.isAccountAbstracted) {
          localStorage.setItem(AA_VERIFIED_CLIENT_KEY, pendingBackup.clientId)
        } else if (aaData.needsRecreate) {
          aaNeedsRecreate = true
          localStorage.removeItem(AA_VERIFIED_CLIENT_KEY)
        }
      } catch {
        // Non-fatal — post-restore effect will re-check
      }

      if (aaNeedsRecreate) {
        markWalletGatePassed()
        setWalletStatus('needs-recreate')
        setWalletError(
          'Your wallet predates gasless mode (account abstraction). Upgrade to trade on Ethereum — export or withdraw funds from your old address first.',
        )
      } else {
        setWalletStatus('ready')
        if (!hasPassedWalletGate()) {
          setWalletStatus('needs-recreate')
          setWalletError(
            'We\'ve upgraded to gasless multi-chain wallets (Ethereum, Solana & BNB Chain). '
            + 'Upgrade now for a fresh account-abstraction wallet backed up to your Google Drive, '
            + 'or keep your current wallet if funds are already there.',
          )
        }
      }

      try {
        await fetch('/api/wallet/rehydrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: pendingBackup.clientId,
            userId: user?.sub,
            addresses: walletsToAddresses(provisioned),
          }),
        })
      } catch {
        // Non-fatal
      }
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Incorrect password')
      setWalletStatus('needs-restore')
    }
  }, [pendingBackup, user?.sub, promoteAfterRestore, accessToken, markBackedUp])

  return (
    <AuthContext.Provider value={{
      user, wallets, walletBackup, walletStatus, walletError, staleWalletActive,
      walletChoices, selectedClientId: pendingBackup?.clientId ?? null, chooseWallet,
      backupCurrentWallet, backupStatus, backupError, walletIsBackedUp, loading,
      googleAccessToken, storeGoogleAccessToken,
      signIn, signOut, createWallet, restoreWallet, deferWalletUpgrade, setWalletError,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

// ── Demo mode (no Google Client ID) ──────────────────────────────────────────

const DEMO_USER: GoogleUser = {
  sub: 'demo_user_001', email: 'demo@tatum.io', name: 'Demo User', picture: '',
}

// Fallback deterministic address for demo when Tatum API is unavailable
function demoAddress(seed: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = (h * 0x01000193) >>> 0 }
  const hex = h.toString(16).padStart(8, '0')
  return `0x${(hex.repeat(5)).slice(0, 40)}`
}

function DemoAuthProviderInner({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<GoogleUser | null>(() => {
    try { return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as GoogleUser | null }
    catch { return null }
  })
  const [wallets, setWallets] = useState<ProvisionedWallet[]>(() => {
    try { return JSON.parse(localStorage.getItem(WALLETS_KEY) ?? 'null') as ProvisionedWallet[] ?? [] }
    catch { return [] }
  })
  const [walletStatus, setWalletStatus] = useState<WalletStatus>(
    () => (wallets.length > 0 ? 'ready' : user ? 'needs-create' : 'idle')
  )
  const [walletError, setWalletError] = useState('')

  const signIn = useCallback(() => {
    setUser(DEMO_USER)
    localStorage.setItem(USER_KEY, JSON.stringify(DEMO_USER))
    setWalletStatus(wallets.length > 0 ? 'ready' : 'needs-create')
  }, [wallets.length])

  const signOut = useCallback(() => {
    setUser(null); setWallets([]); setWalletStatus('idle'); setWalletError('')
    localStorage.removeItem(USER_KEY); localStorage.removeItem(WALLETS_KEY)
  }, [])

  const createWallet = useCallback(async (password: string) => {
    setWalletStatus('provisioning')
    setWalletError('')
    try {
      // In demo mode, try the real Tatum backend first, fall back to derived address
      let provisioned: ProvisionedWallet[]
      try {
        const provRes = await fetch('/api/wallet/provision', { method: 'POST' })
        const prov = await readJsonResponse<{ addresses?: Record<string, string>; error?: string }>(
          provRes,
          '/api/wallet/provision',
        )
        const evmAddress = prov.addresses?.['ethereum-mainnet'] ?? Object.values(prov.addresses ?? {}).find(a => a.startsWith('0x'))
        provisioned = buildWalletsFromAddresses(
          prov.addresses ?? { 'ethereum-mainnet': evmAddress ?? demoAddress(password + 'demo') },
        )
      } catch {
        // Fallback: derive a deterministic address from the password + user id
        provisioned = buildWalletsFromAddresses({ 'ethereum-mainnet': demoAddress(password + DEMO_USER.sub) })
      }
      // Encrypt a dummy payload to validate password on restore
      const sentinel = await encrypt('tatum_demo_ok', password)
      localStorage.setItem('tatum_demo_sentinel', JSON.stringify(sentinel))
      setWallets(provisioned)
      localStorage.setItem(WALLETS_KEY, JSON.stringify(provisioned))
      setWalletStatus('ready')
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Creation failed')
      setWalletStatus('needs-create')
    }
  }, [])

  const restoreWallet = useCallback(async (password: string) => {
    setWalletStatus('restoring')
    setWalletError('')
    try {
      const raw = localStorage.getItem('tatum_demo_sentinel')
      if (raw) {
        await decrypt(JSON.parse(raw), password)
      }
      setWalletStatus('ready')
    } catch {
      setWalletError('Incorrect password')
      setWalletStatus('needs-restore')
    }
  }, [])

  const deferWalletUpgrade = useCallback(() => {
    markWalletGatePassed()
    setWalletStatus('ready')
    setWalletError('')
  }, [])

  return (
    <AuthContext.Provider value={{
      user, wallets, walletBackup: null, walletStatus, walletError, staleWalletActive: false,
      walletChoices: [], selectedClientId: null, chooseWallet: async () => {},
      backupCurrentWallet: async () => {}, backupStatus: 'idle', backupError: '',
      walletIsBackedUp: true, loading: false,
      googleAccessToken: null, storeGoogleAccessToken: () => {},
      signIn, signOut, createWallet, restoreWallet, deferWalletUpgrade, setWalletError,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

// ── Public provider ───────────────────────────────────────────────────────────

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

export function AuthProvider({ children }: { children: ReactNode }) {
  if (GOOGLE_CLIENT_ID) {
    return (
      <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
        <AuthProviderInner>{children}</AuthProviderInner>
      </GoogleOAuthProvider>
    )
  }
  return <DemoAuthProviderInner>{children}</DemoAuthProviderInner>
}
