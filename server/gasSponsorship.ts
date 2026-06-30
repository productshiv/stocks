import { type TatumWalletsSdk, WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { BSC_MAINNET } from './chains.js'
import { walletChainForId } from './walletChains.js'

const GAS_ALLOWANCE_ETH = process.env.TATUM_GAS_ALLOWANCE_ETH ?? '1'

export interface GasSponsorshipStatus {
  chainId: WalletChain
  allowanceLimit: number
  gasUsage: number
}

/**
 * Tatum custodian REST: GET/PATCH /v4/wallets/gas-sponsorship/chains.
 * BSC is not on this list — AA gas on BNB Chain uses Portal sponsorGas only (not custodian allowance).
 */
export function isTatumCustodianGasSponsorshipSupported(chain: string): boolean {
  return chain !== BSC_MAINNET
}

/** @deprecated Use isTatumCustodianGasSponsorshipSupported */
export const isPortalGasSponsorshipSupported = isTatumCustodianGasSponsorshipSupported

/** Per-tx sponsorGas flag for Portal sign/sendAssets (AA wallets, incl. BSC when policy is set). */
export function chainUsesSponsorGas(_chain: string): boolean {
  return true
}

export function walletChainFor(chain: string): WalletChain {
  return walletChainForId(chain)
}

interface GasSponsorshipPeriod {
  gasAllowanceLimit?: string
  gasUsage?: string
}

interface GasSponsorshipChainEntry {
  chainId?: string
  currentPeriod?: GasSponsorshipPeriod
}

function parseGasStatus(walletChain: WalletChain, entry: GasSponsorshipChainEntry | null | undefined): GasSponsorshipStatus {
  return {
    chainId: walletChain,
    allowanceLimit: parseFloat(entry?.currentPeriod?.gasAllowanceLimit ?? '0'),
    gasUsage: parseFloat(entry?.currentPeriod?.gasUsage ?? '0'),
  }
}

async function readGasSponsorshipStatus(
  sdk: TatumWalletsSdk,
  walletChain: WalletChain,
): Promise<GasSponsorshipStatus> {
  const chains = await sdk.custodian.getGasSponsorshipChains({
    query: { chains: [walletChain] },
  })
  const entry = Array.isArray(chains)
    ? chains.find(c => c.chainId === walletChain) ?? chains[0]
    : null
  return parseGasStatus(walletChain, entry)
}

function isUnsupportedCustodianGasChainError(err: unknown): boolean {
  if (!(err instanceof WalletsApiError) || err.status !== 400) return false
  const body = err.body != null
    ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
    : ''
  const msg = `${err.message} ${body}`
  return msg.includes('Chain is not supported') || msg.includes('not supported for Portal Wallets')
}

export class GasSponsorshipNotReadyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GasSponsorshipNotReadyError'
  }
}

/**
 * Configure Tatum custodian gas allowance (Ethereum, Base, …).
 * BSC: skipped — use Portal Admin gas policy + sponsorGas on sign/sendAssets instead.
 */
export async function ensureGasSponsorship(
  sdk: TatumWalletsSdk,
  chain: string,
): Promise<GasSponsorshipStatus> {
  const walletChain = walletChainFor(chain)

  if (!isTatumCustodianGasSponsorshipSupported(chain)) {
    console.log(
      `[gas] Skipping custodian allowance API on ${chain} — `
      + 'BSC uses Portal sponsorGas (not Tatum gas-sponsorship/chains)',
    )
    return { chainId: walletChain, allowanceLimit: 0, gasUsage: 0 }
  }

  const target = parseFloat(GAS_ALLOWANCE_ETH)

  let status: GasSponsorshipStatus
  try {
    status = await readGasSponsorshipStatus(sdk, walletChain)
  } catch (err) {
    if (isUnsupportedCustodianGasChainError(err)) {
      console.log(
        `[gas] Custodian gas API rejected ${walletChain} — using Portal sponsorGas only`,
      )
      return { chainId: walletChain, allowanceLimit: 0, gasUsage: 0 }
    }
    throw new GasSponsorshipNotReadyError(
      `Could not read gas sponsorship for ${walletChain}: ${err instanceof Error ? err.message : err}`,
    )
  }

  const needsUpdate = status.allowanceLimit < target
    || (status.allowanceLimit > 0 && status.gasUsage >= status.allowanceLimit * 0.95)

  if (!needsUpdate && status.allowanceLimit > 0) {
    console.log(`[gas] Sponsorship ok on ${walletChain} (${status.gasUsage}/${status.allowanceLimit} used)`)
    return status
  }

  try {
    await sdk.custodian.updateGasSponsorship({
      path: { chain: walletChain },
      body: { value: GAS_ALLOWANCE_ETH },
    })
    console.log(`[gas] Set sponsorship allowance to ${GAS_ALLOWANCE_ETH} on ${walletChain}`)
  } catch (err) {
    throw new GasSponsorshipNotReadyError(
      `Failed to set gas sponsorship on ${walletChain}: ${err instanceof Error ? err.message : err}. `
      + 'Contact Tatum support to enable gas sponsorship on your custodian account.',
    )
  }

  status = await readGasSponsorshipStatus(sdk, walletChain)
  if (status.allowanceLimit <= 0) {
    throw new GasSponsorshipNotReadyError(
      `Gas sponsorship allowance on ${walletChain} is still 0 after updateGasSponsorship. `
      + 'Your Tatum custodian account likely does not have gas sponsorship enabled — contact Tatum support.',
    )
  }

  return status
}

export function formatGasSponsorshipHint(err: unknown): string | null {
  let msg = err instanceof Error ? err.message : String(err)
  if (err instanceof WalletsApiError && err.body != null) {
    msg += typeof err.body === 'string' ? err.body : JSON.stringify(err.body)
  }
  if (!msg.includes('insufficient funds for gas')) return null
  return 'Gas was not sponsored for this transaction. For BNB Chain, enable a gas policy for eip155:56 '
    + 'in Portal Admin (Account Abstraction). For Ethereum, ensure Tatum custodian gas allowance is set '
    + `and the wallet has isAccountAbstracted: true (server targets ${GAS_ALLOWANCE_ETH} native units on supported chains).`
}
