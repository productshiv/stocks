import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../contexts/AuthContext'
import {
  exportWalletPrivateKeys,
  finalizeExportedWallet,
  persistRetrofitBackupShares,
  type ExportedKeys,
  type LibRecoveryResult,
} from '../lib/walletExport'
import { rescueUsdcFromSmartWallet, canRescueUsdcOnBsc, BSC_RESCUE_BLOCKED_MESSAGE } from '../lib/bscAaRescue'
import { explorerTxUrl } from '../lib/chains'
import { decrypt } from '../lib/crypto'
import { executeWithdraw, fetchPortfolioAllChains } from '../lib/api'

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
  const [finalizing, setFinalizing] = useState(false)
  const [rescuing, setRescuing] = useState(false)
  const [rescueStatus, setRescueStatus] = useState('')
  const [rescueTx, setRescueTx] = useState<string | null>(null)
  const [exportPassword, setExportPassword] = useState('')
  const [mpcWithdrawing, setMpcWithdrawing] = useState(false)
  const [mpcTx, setMpcTx] = useState<string | null>(null)

  const isLegacyWallet = !walletBackup?.encryptedBackupShares?.secp256k1
    || !walletBackup?.encryptedBackupShares?.ed25519

  const rescueAvailable = keys?.evmOwnerAddress && keys?.evmSmartWalletAddress
    ? canRescueUsdcOnBsc(keys.evmOwnerAddress, keys.evmSmartWalletAddress)
    : false

  const ownerMatchesAppAddress = keys?.evmOwnerAddress && keys?.evmSmartWalletAddress
    && keys.evmOwnerAddress.toLowerCase() === keys.evmSmartWalletAddress.toLowerCase()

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
      setExportPassword(password)
      setPassword('')
      setStatus('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed')
      setStatus('')
    } finally {
      setLoading(false)
    }
  }

  async function handleMpcWithdraw() {
    if (!walletBackup?.clientId || !keys?.evmSmartWalletAddress || !keys.evmOwnerAddress || !exportPassword) return
    setMpcWithdrawing(true)
    setError('')
    setRescueStatus('')
    try {
      const enc = walletBackup.encryptedShares.secp256k1
      if (!enc) throw new Error('Signing key not available — unlock your wallet and try again')
      const portfolio = await fetchPortfolioAllChains(keys.evmSmartWalletAddress)
      const usdc = portfolio.portfolio.find(
        item => String(item.chain) === 'bsc-mainnet' && String(item.symbol ?? '').toUpperCase() === 'USDC',
      )
      const amount = String(usdc?.balance ?? '')
      if (!amount || parseFloat(amount) <= 0) throw new Error('No BSC USDC balance found on your app address')
      const share = await decrypt(enc, exportPassword)
      const result = await executeWithdraw({
        clientId: walletBackup.clientId,
        share,
        chain: 'bsc-mainnet',
        token: 'USDC',
        amount,
        toAddress: keys.evmOwnerAddress,
        walletAddress: keys.evmSmartWalletAddress,
      })
      setMpcTx(result.transactionHash)
      setRescueStatus('USDC sent via in-app MPC signing.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MPC withdraw failed')
    } finally {
      setMpcWithdrawing(false)
    }
  }

  async function handleRescueUsdc() {
    if (!keys?.evmPrivateKey || !keys.evmSmartWalletAddress || !keys.evmOwnerAddress) return
    setRescuing(true)
    setError('')
    setRescueStatus('')
    setRescueTx(null)
    try {
      const result = await rescueUsdcFromSmartWallet({
        evmPrivateKey: keys.evmPrivateKey as `0x${string}`,
        smartWalletAddress: keys.evmSmartWalletAddress as `0x${string}`,
        recipientAddress: keys.evmOwnerAddress as `0x${string}`,
        onProgress: setRescueStatus,
      })
      setRescueTx(result.userOperationHash)
      setRescueStatus('USDC sent to your MetaMask owner address.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rescue failed')
      setRescueStatus('')
    } finally {
      setRescuing(false)
    }
  }

  async function handleFinalize() {
    if (!walletBackup?.clientId || !keys?.walletIdsToFinalize.length) return
    setFinalizing(true)
    setError('')
    try {
      await finalizeExportedWallet(walletBackup.clientId, keys.walletIdsToFinalize)
      setKeys({ ...keys, exportFinalized: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disable in-app wallet')
    } finally {
      setFinalizing(false)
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
                  <li>Export disables in-app MPC signing only after you click &quot;Disable in-app wallet&quot;</li>
                  <li>Gasless wallets: funds sit at your app address, not the MetaMask address from this key</li>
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
              {keys.evmPrivateKey && keys.evmSmartWalletAddress && keys.evmOwnerAddress && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 space-y-2">
                  <p className="text-amber-200 text-sm font-medium">Two addresses — both libraries agree on the owner key</p>
                  <p className="text-ink-muted text-xs leading-relaxed">
                    <code className="text-[10px]">reconstructPrivateKey</code> (Tatum SDK) and{' '}
                    <code className="text-[10px]">recoverSecp256k1Key</code> (Portal eject-js) both return the MPC owner key (MetaMask address).
                    Your app shows a <strong className="text-ink-secondary">gasless wallet address</strong> where deposits land — not the same as the exported key.
                  </p>
                  {!ownerMatchesAppAddress && (
                    <p className="text-ink-muted text-xs leading-relaxed">
                      On BNB Chain, only <strong className="text-ink-secondary">Tatum&apos;s MPC signer</strong> can move funds from the app address today.
                      Rescue via Pimlico only works if we know Tatum&apos;s smart-wallet factory — yours does not match standard layouts.
                    </p>
                  )}
                  <p className="text-ink-muted text-[11px] font-mono break-all">
                    App / funds: {keys.evmSmartWalletAddress}
                  </p>
                  <p className="text-ink-muted text-[11px] font-mono break-all">
                    Exported key / MetaMask: {keys.evmOwnerAddress}
                  </p>
                </div>
              )}
              {keys.recoveryComparison && (
                <RecoveryComparisonBlock
                  comparison={keys.recoveryComparison}
                  copied={copied}
                  onCopy={copyValue}
                />
              )}
              {error && (
                <p className="text-loss text-sm bg-loss-muted border border-loss/20 rounded-xl px-3 py-2">{error}</p>
              )}
              {rescueStatus && (
                <p className="text-ink-muted text-xs text-center">{rescueStatus}</p>
              )}
              {rescueTx && (
                <p className="text-gain text-xs text-center">
                  <a
                    href={explorerTxUrl('bsc-mainnet', rescueTx)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-gain/80"
                  >
                    View on BscScan
                  </a>
                </p>
              )}
              {mpcTx && (
                <p className="text-gain text-xs text-center">
                  <a
                    href={explorerTxUrl('bsc-mainnet', mpcTx)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-gain/80"
                  >
                    View MPC withdraw on BscScan
                  </a>
                </p>
              )}
              {keys.evmSmartWalletAddress && keys.evmOwnerAddress && !mpcTx && !rescueTx && !ownerMatchesAppAddress && (
                <button
                  type="button"
                  disabled={mpcWithdrawing || !exportPassword}
                  onClick={() => { void handleMpcWithdraw() }}
                  className="w-full bg-gain hover:bg-gain/90 disabled:opacity-40 text-[#04140C] font-semibold py-3 rounded-xl transition-all"
                >
                  {mpcWithdrawing ? 'Withdrawing via MPC…' : 'Withdraw USDC with MPC password'}
                </button>
              )}
              {keys.evmPrivateKey && keys.evmSmartWalletAddress && keys.evmOwnerAddress && !rescueTx && !mpcTx && rescueAvailable && (
                <button
                  type="button"
                  disabled={rescuing}
                  onClick={() => { void handleRescueUsdc() }}
                  className="w-full bg-accent hover:bg-accent-hover disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-all"
                >
                  {rescuing ? 'Rescuing USDC…' : 'Rescue USDC to MetaMask (BNB Chain)'}
                </button>
              )}
              {keys.evmPrivateKey && keys.evmSmartWalletAddress && keys.evmOwnerAddress && !rescueAvailable && !ownerMatchesAppAddress && !mpcTx && !rescueTx && (
                <p className="text-ink-muted text-[11px] leading-relaxed rounded-xl border border-hairline px-3 py-2">
                  {BSC_RESCUE_BLOCKED_MESSAGE}
                </p>
              )}
              <p className="text-ink-muted text-[11px] leading-relaxed">
                Keys are shown only in this session. Close this window when done — they are not saved in the app.
              </p>
              {!keys.exportFinalized && keys.walletIdsToFinalize.length > 0 && (
                <button
                  type="button"
                  disabled={finalizing}
                  onClick={() => { void handleFinalize() }}
                  className="w-full border border-loss/40 text-loss hover:bg-loss-muted/30 disabled:opacity-40 font-medium py-2.5 rounded-xl text-sm transition-all"
                >
                  {finalizing ? 'Disabling…' : 'Disable in-app wallet (after funds moved)'}
                </button>
              )}
              {keys.exportFinalized && (
                <p className="text-ink-muted text-xs text-center">In-app MPC wallet disabled.</p>
              )}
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

function RecoveryComparisonBlock({
  comparison,
  copied,
  onCopy,
}: {
  comparison: ExportedKeys['recoveryComparison']
  copied: string | null
  onCopy: (label: string, value: string) => void
}) {
  const { tatumSdk, portalEject, evmKeysMatch, solanaKeysMatch } = comparison
  const showSolana = tatumSdk.solanaPrivateKey || portalEject.solanaPrivateKey

  return (
    <div className="rounded-xl border border-hairline bg-surface-raised p-4 space-y-3">
      <div>
        <p className="text-ink-primary text-sm font-medium">Library comparison</p>
        <p className="text-ink-muted text-[11px] mt-0.5">
          Same client + custodian shares, recovered with both libraries locally.
        </p>
      </div>

      <MatchBadge label="EVM keys" match={evmKeysMatch} />
      <LibKeyBlock
        title="Tatum SDK"
        subtitle="reconstructPrivateKey"
        result={tatumSdk}
        curve="evm"
        copyId="evm-tatum"
        copied={copied}
        onCopy={onCopy}
      />
      <LibKeyBlock
        title="Portal eject-js"
        subtitle="recoverSecp256k1Key"
        result={portalEject}
        curve="evm"
        copyId="evm-portal"
        copied={copied}
        onCopy={onCopy}
      />

      {showSolana && (
        <>
          <div className="border-t border-hairline pt-3" />
          <MatchBadge label="Solana keys" match={solanaKeysMatch} />
          <LibKeyBlock
            title="Tatum SDK"
            subtitle="reconstructPrivateKey"
            result={tatumSdk}
            curve="sol"
            copyId="sol-tatum"
            copied={copied}
            onCopy={onCopy}
          />
          <LibKeyBlock
            title="Portal eject-js"
            subtitle="recoverEd25519Key"
            result={portalEject}
            curve="sol"
            copyId="sol-portal"
            copied={copied}
            onCopy={onCopy}
          />
        </>
      )}
    </div>
  )
}

function MatchBadge({ label, match }: { label: string; match: boolean }) {
  return (
    <p className={`text-xs font-medium ${match ? 'text-gain' : 'text-loss'}`}>
      {match ? '✓' : '✗'} {label} {match ? 'match' : 'do not match'}
    </p>
  )
}

function LibKeyBlock({
  title,
  subtitle,
  result,
  curve,
  copyId,
  copied,
  onCopy,
}: {
  title: string
  subtitle: string
  result: LibRecoveryResult
  curve: 'evm' | 'sol'
  copyId: string
  copied: string | null
  onCopy: (label: string, value: string) => void
}) {
  const privateKey = curve === 'evm' ? result.evmPrivateKey : result.solanaPrivateKey
  const ownerAddress = curve === 'evm' ? result.evmOwnerAddress : null

  return (
    <div className="rounded-lg border border-hairline bg-surface-card px-3 py-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-ink-secondary text-xs font-medium">{title}</p>
          <p className="text-ink-muted text-[10px] font-mono">{subtitle}</p>
        </div>
        {privateKey && (
          <button
            type="button"
            onClick={() => { onCopy(copyId, privateKey) }}
            className="text-[10px] text-accent hover:text-accent-hover font-medium shrink-0"
          >
            {copied === copyId ? 'Copied' : 'Copy key'}
          </button>
        )}
      </div>
      {result.error && curve === 'evm' && !privateKey && (
        <p className="text-loss text-[10px]">{result.error}</p>
      )}
      {ownerAddress && (
        <p className="text-ink-muted text-[10px] font-mono break-all">Address: {ownerAddress}</p>
      )}
      {privateKey ? (
        <p className="text-ink-secondary text-[10px] font-mono break-all select-all">{privateKey}</p>
      ) : (
        !result.error && <p className="text-ink-muted text-[10px]">No key recovered</p>
      )}
      {result.error && privateKey && curve === 'sol' && (
        <p className="text-loss text-[10px]">{result.error}</p>
      )}
    </div>
  )
}