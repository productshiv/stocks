import { type TatumWalletsSdk, WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { BSC_WALLET_CHAIN, tatumNetworkSlug, walletChainForId } from './walletChains.js'

const TATUM_API_KEY = process.env.TATUM_API_KEY ?? ''
const TATUM_BASE = 'https://api.tatum.io'

const WALLET_CHAIN: Record<string, WalletChain> = {
  'bsc-mainnet': BSC_WALLET_CHAIN,
  'base-mainnet': WalletChain.BASE_MAINNET,
  'ethereum-mainnet': WalletChain.ETHEREUM_MAINNET,
  'arb-one-mainnet': WalletChain.ARBITRUM_MAINNET,
  'polygon-mainnet': WalletChain.POLYGON_MAINNET,
  'monad-mainnet': WalletChain.MONAD_MAINNET,
}

/** Custodian gas allowance per period (native units, e.g. BNB on BSC). */
const GAS_ALLOWANCE_ETH = process.env.TATUM_GAS_ALLOWANCE_ETH ?? '1'

export interface GasSponsorshipStatus {
  chainId: WalletChain
  allowanceLimit: number
  gasUsage: number
}

export function walletChainFor(chain: string): WalletChain {
  return WALLET_CHAIN[chain] ?? walletChainForId(chain)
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

/** BSC is eip155:56 — not in @tatumio/wallet-sdk WALLET_CHAINS, so call Tatum REST directly. */
async function readBscGasSponsorshipDirect(network: string): Promise<GasSponsorshipStatus> {
  if (!TATUM_API_KEY) {
    throw new GasSponsorshipNotReadyError('TATUM_API_KEY not set — cannot configure gas sponsorship')
  }
  const res = await fetch(`${TATUM_BASE}/v4/wallets/gas-sponsorship/chains?chains=${encodeURIComponent(network)}`, {
    headers: { 'x-api-key': TATUM_API_KEY },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Tatum gas sponsorship read ${res.status}: ${body.slice(0, 200)}`)
  }
  const chains = await res.json() as GasSponsorshipChainEntry[]
  const entry = Array.isArray(chains)
    ? chains.find(c => c.chainId === BSC_WALLET_CHAIN || c.chainId?.includes('56')) ?? chains[0]
    : null
  return parseGasStatus(BSC_WALLET_CHAIN, entry)
}

async function updateBscGasSponsorshipDirect(network: string, value: string): Promise<void> {
  if (!TATUM_API_KEY) {
    throw new GasSponsorshipNotReadyError('TATUM_API_KEY not set — cannot configure gas sponsorship')
  }
  const res = await fetch(`${TATUM_BASE}/v4/wallets/gas-sponsorship/chains/${encodeURIComponent(network)}`, {
    method: 'PATCH',
    headers: { 'x-api-key': TATUM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Tatum gas sponsorship update ${res.status}: ${body.slice(0, 200)}`)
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

export class GasSponsorshipNotReadyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GasSponsorshipNotReadyError'
  }
}

/** Ensure custodian gas sponsorship is configured for the chain (required for sponsorGas: true). */
export async function ensureGasSponsorship(
  sdk: TatumWalletsSdk,
  chain: string,
): Promise<GasSponsorshipStatus> {
  const walletChain = walletChainFor(chain)
  const target = parseFloat(GAS_ALLOWANCE_ETH)
  const network = tatumNetworkSlug(chain)

  if (chain === 'bsc-mainnet') {
    let status: GasSponsorshipStatus
    try {
      status = await readBscGasSponsorshipDirect(network)
    } catch (err) {
      console.warn(
        '[gas] BSC sponsorship read failed — attempting configure:',
        err instanceof Error ? err.message : err,
      )
      try {
        await updateBscGasSponsorshipDirect(network, GAS_ALLOWANCE_ETH)
        console.log(`[gas] Set BSC sponsorship allowance to ${GAS_ALLOWANCE_ETH} via Tatum REST (${network})`)
        status = await readBscGasSponsorshipDirect(network)
      } catch (updateErr) {
        console.warn(
          '[gas] BSC sponsorship configure failed:',
          updateErr instanceof Error ? updateErr.message : updateErr,
        )
        return { chainId: walletChain, allowanceLimit: target, gasUsage: 0 }
      }
    }

    const needsUpdate = status.allowanceLimit < target
      || (status.allowanceLimit > 0 && status.gasUsage >= status.allowanceLimit * 0.95)

    if (needsUpdate) {
      try {
        await updateBscGasSponsorshipDirect(network, GAS_ALLOWANCE_ETH)
        console.log(`[gas] Updated BSC sponsorship allowance to ${GAS_ALLOWANCE_ETH}`)
        status = await readBscGasSponsorshipDirect(network)
      } catch (err) {
        console.warn('[gas] BSC sponsorship update failed:', err instanceof Error ? err.message : err)
      }
    } else if (status.allowanceLimit > 0) {
      console.log(`[gas] BSC sponsorship ok (${status.gasUsage}/${status.allowanceLimit} BNB used)`)
    }
    return status
  }

  let status: GasSponsorshipStatus
  try {
    status = await readGasSponsorshipStatus(sdk, walletChain)
  } catch (err) {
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
  return 'Gas sponsorship did not cover this transaction — your wallet has no native gas on this chain. '
    + 'This usually means Tatum custodian gas sponsorship is not active (allowance is 0) or this wallet '
    + 'was created without account abstraction. Transactions require both isAccountAbstracted: true and a non-zero '
    + `gas allowance via updateGasSponsorship (server targets ${GAS_ALLOWANCE_ETH} native units on BNB Chain).`
}
