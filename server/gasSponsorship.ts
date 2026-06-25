import { type TatumWalletsSdk, WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { BSC_WALLET_CHAIN } from './walletChains.js'

const WALLET_CHAIN: Record<string, WalletChain> = {
  'bsc-mainnet': BSC_WALLET_CHAIN,
  'base-mainnet': WalletChain.BASE_MAINNET,
  'ethereum-mainnet': WalletChain.ETHEREUM_MAINNET,
  'arb-one-mainnet': WalletChain.ARBITRUM_MAINNET,
  'polygon-mainnet': WalletChain.POLYGON_MAINNET,
  'monad-mainnet': WalletChain.MONAD_MAINNET,
}

/** Custodian gas allowance per period (native units, e.g. ETH on Base). */
const GAS_ALLOWANCE_ETH = process.env.TATUM_GAS_ALLOWANCE_ETH ?? '1'

export interface GasSponsorshipStatus {
  chainId: WalletChain
  allowanceLimit: number
  gasUsage: number
}

export function walletChainFor(chain: string): WalletChain {
  return WALLET_CHAIN[chain] ?? BSC_WALLET_CHAIN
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
  return {
    chainId: walletChain,
    allowanceLimit: parseFloat(entry?.currentPeriod?.gasAllowanceLimit ?? '0'),
    gasUsage: parseFloat(entry?.currentPeriod?.gasUsage ?? '0'),
  }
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

  let status: GasSponsorshipStatus
  try {
    status = await readGasSponsorshipStatus(sdk, walletChain)
  } catch (err) {
    // BSC uses eip155:56 — Tatum SDK gas API may not resolve it yet; try configure anyway.
    if (chain === 'bsc-mainnet') {
      console.warn(
        '[gas] BSC sponsorship read failed — attempting configure:',
        err instanceof Error ? err.message : err,
      )
      try {
        await sdk.custodian.updateGasSponsorship({
          path: { chain: walletChain },
          body: { value: GAS_ALLOWANCE_ETH },
        })
        console.log(`[gas] Set sponsorship allowance to ${GAS_ALLOWANCE_ETH} on ${walletChain}`)
      } catch (updateErr) {
        console.warn(
          '[gas] BSC sponsorship configure failed (swaps may need native BNB):',
          updateErr instanceof Error ? updateErr.message : updateErr,
        )
      }
      return {
        chainId: walletChain,
        allowanceLimit: target,
        gasUsage: 0,
      }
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
  return 'Gas sponsorship did not cover this transaction — your wallet has no native gas on this chain. '
    + 'This usually means Tatum custodian gas sponsorship is not active (allowance is 0) or this wallet '
    + 'was created without account abstraction. Transactions require both isAccountAbstracted: true and a non-zero '
    + `gas allowance via updateGasSponsorship (server targets ${GAS_ALLOWANCE_ETH} native units on BNB Chain).`
}
