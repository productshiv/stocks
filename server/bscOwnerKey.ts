import { reconstructPrivateKey, type TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { mintClientSigningToken } from './walletRehydrate.js'
import { retrofitBackupFromSigningShares } from './walletBackup.js'

async function enableEject(
  sdk: TatumWalletsSdk,
  clientId: string,
  walletId: string,
): Promise<void> {
  try {
    await sdk.custodian.enableEject({
      path: { clientId },
      body: { walletId },
    })
  } catch (err) {
    console.warn(
      `[bsc] enableEject ${walletId.slice(0, 8)}…:`,
      err instanceof Error ? err.message : err,
    )
  }
}

/** Reconstruct MPC owner EOA private key (MetaMask address) for Pimlico userOps on BSC. */
export async function resolveEvmOwnerPrivateKey(opts: {
  sdk: TatumWalletsSdk
  clientId: string
  secp256k1SigningShare: string
  ed25519SigningShare: string
}): Promise<`0x${string}`> {
  const details = await opts.sdk.custodian.getClient({ path: { clientId: opts.clientId } })
  const secpWallet = details.wallets?.find(w => w.curve === 'SECP256K1')
  if (!secpWallet?.id) throw new Error('EVM wallet not found')

  await enableEject(opts.sdk, opts.clientId, secpWallet.id)

  const shares = await opts.sdk.custodian.getEjectableBackupShares({
    path: { clientId: opts.clientId, walletId: secpWallet.id },
  })
  if (!shares.custodianBackupShare) {
    throw new Error('Custodian backup share is not available — try Export private key flow')
  }

  const backup = await retrofitBackupFromSigningShares(
    opts.sdk,
    opts.clientId,
    {
      secp256k1: opts.secp256k1SigningShare,
      ed25519: opts.ed25519SigningShare,
    },
  )

  const pk = await reconstructPrivateKey({
    curve: 'SECP256K1',
    clientShare: backup.secp256k1,
    custodianShare: shares.custodianBackupShare,
  })

  return (pk.startsWith('0x') ? pk : `0x${pk}`) as `0x${string}`
}
