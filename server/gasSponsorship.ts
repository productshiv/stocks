import { type TatumWalletsSdk, WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'

const WALLET_CHAIN: Record<string, WalletChain> = {
  'base-mainnet': WalletChain.BASE_MAINNET,
  'ethereum-mainnet': WalletChain.ETHEREUM_MAINNET,
  'arb-one-mainnet': WalletChain.ARBITRUM_MAINNET,
  'polygon-mainnet': WalletChain.POLYGON_MAINNET,
  'monad-mainnet': WalletChain.MONAD_MAINNET,
}

/** Custodian gas allowance per period (native units, e.g. ETH on Base). */
const GAS_ALLOWANCE_ETH = process.env.TATUM_GAS_ALLOWANCE_ETH ?? '1'

export function walletChainFor(chain: string): WalletChain {
  return WALLET_CHAIN[chain] ?? WalletChain.BASE_MAINNET
}

/** Ensure custodian gas sponsorship is configured for the chain (required for sponsorGas: true). */
export async function ensureGasSponsorship(
  sdk: TatumWalletsSdk,
  chain: string,
): Promise<void> {
  const walletChain = walletChainFor(chain)

  let needsUpdate = true
  try {
    const chains = await sdk.custodian.getGasSponsorshipChains({
      query: { chains: [walletChain] },
    })
    const entry = Array.isArray(chains)
      ? chains.find(c => c.chainId === walletChain) ?? chains[0]
      : null
    const limit = parseFloat(entry?.currentPeriod?.gasAllowanceLimit ?? '0')
    const usage = parseFloat(entry?.currentPeriod?.gasUsage ?? '0')
    needsUpdate = limit < parseFloat(GAS_ALLOWANCE_ETH) || usage >= limit * 0.95
    if (!needsUpdate) {
      console.log(`[gas] Sponsorship ok on ${walletChain} (${usage}/${limit} used)`)
      return
    }
  } catch (err) {
    console.warn(
      `[gas] Could not read sponsorship status for ${walletChain}:`,
      err instanceof Error ? err.message : err,
    )
  }

  await sdk.custodian.updateGasSponsorship({
    path: { chain: walletChain },
    body: { value: GAS_ALLOWANCE_ETH },
  })
  console.log(`[gas] Set sponsorship allowance to ${GAS_ALLOWANCE_ETH} on ${walletChain}`)
}

export function formatGasSponsorshipHint(err: unknown): string | null {
  let msg = err instanceof Error ? err.message : String(err)
  if (err instanceof WalletsApiError && err.body != null) {
    msg += typeof err.body === 'string' ? err.body : JSON.stringify(err.body)
  }
  if (!msg.includes('insufficient funds for gas')) return null
  return 'Gas sponsorship did not cover this transaction — your wallet has 0 ETH on Base. '
    + 'Account abstraction is enabled, but Tatum custodian gas sponsorship must be active '
    + `(allowance via updateGasSponsorship). Server sets ${GAS_ALLOWANCE_ETH} ETH allowance on Base before swaps.`
}
