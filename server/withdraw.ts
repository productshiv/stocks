import {
  type TatumWalletsSdk,
  type WalletChain,
  WalletsApiError,
} from '@tatumio/wallet-sdk'
import { mintLegacySigningToken, resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { ensureGasSponsorship, formatGasSponsorshipHint } from './gasSponsorship.js'
import { withTimeout } from './timeout.js'
import { portalRpcUrl, tatumRpcUrl } from './evmRpc.js'
import { walletChainForId } from './walletChains.js'
import { USDC_BY_CHAIN, USDT_BY_CHAIN, WETH_BY_CHAIN } from './chains.js'
import { STOCKS } from './stocks.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'

export interface WithdrawRequest {
  chain: string
  token: string
  amount: string
  toAddress: string
}

function tokenContract(chain: string, token: string): string | null {
  const upper = token.toUpperCase()
  if (token.startsWith('0x') && token.length === 42) return token
  if (upper === 'BNB' || upper === 'ETH' || upper === 'POL' || upper === 'MON') return 'NATIVE'
  if (upper === 'USDC') return USDC_BY_CHAIN[chain] ?? null
  if (upper === 'USDT') return USDT_BY_CHAIN[chain] ?? null
  if (upper === 'WETH') return WETH_BY_CHAIN[chain] ?? null
  const stock = STOCKS.find(
    s => s.chain === chain && (s.symbol.toUpperCase() === upper || s.contract.toLowerCase() === token.toLowerCase()),
  )
  if (stock && !stock.isNative) return stock.contract
  return null
}

function evmWalletAddress(record: ClientRecord, override?: string): string {
  return override
    ?? record.addresses?.['bsc-mainnet']
    ?? record.addresses?.['ethereum-mainnet']
    ?? ''
}

function portalErrorText(err: unknown): string {
  if (err instanceof WalletsApiError) {
    const body = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    return body ? `${err.message}: ${body}` : err.message
  }
  return err instanceof Error ? err.message : String(err)
}

function buildTokenArg(token: string): string {
  return token === 'NATIVE' ? 'NATIVE' : token
}

function isBscPortalAaError(err: unknown): boolean {
  const portal = portalErrorText(err)
  return (portal.includes('Alchemy URL not found') || portal.includes('TX_BUILD_FAILED'))
    && (portal.includes('chainReferenceId 56') || portal.includes('eip155:56'))
}

interface WithdrawAttempt {
  rpcUrl: string
  sponsorGas: boolean
  label: string
}

function bscAaWithdrawAttempts(chain: string, apiKey: string): WithdrawAttempt[] {
  return [
    { rpcUrl: tatumRpcUrl(chain, apiKey), sponsorGas: true, label: 'sponsored+tatum' },
    { rpcUrl: tatumRpcUrl(chain, apiKey), sponsorGas: false, label: 'self-pay+tatum' },
    { rpcUrl: portalRpcUrl(chain), sponsorGas: true, label: 'sponsored+portal-rpc' },
    { rpcUrl: portalRpcUrl(chain), sponsorGas: false, label: 'self-pay+portal-rpc' },
  ]
}

/** Same Portal AA path as Ethereum — SDK 0.4.0 BSC uses the same sendAssets + sponsorGas flow. */
export async function executeWithdraw(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  body: WithdrawRequest
  walletAddress?: string
}): Promise<string> {
  const { sdk, record, walletChain, chain, share, apiKey, body } = opts
  const token = tokenContract(chain, body.token)
  if (!token) throw new Error(`Unsupported withdraw token: ${body.token}`)

  const walletAddress = evmWalletAddress(record, opts.walletAddress)
  if (!walletAddress) throw new Error('Wallet address not found — unlock your wallet and try again')

  await ensureGasSponsorship(sdk, chain)

  const signingToken = await resolveClientSigningToken(sdk, record)
  const client = sdk.initClient({ token: signingToken })
  const details = await client.getClientDetails()

  if (!details.isAccountAbstracted) {
    if (chain !== 'bsc-mainnet') {
      throw new Error(
        'This wallet was created before gasless mode (isAccountAbstracted is false). '
        + 'Upgrade your wallet to use account abstraction.',
      )
    }
    const legacyToken = await mintLegacySigningToken(sdk, record.id)
    const legacyClient = sdk.initClient({ token: legacyToken })
    console.log(`[withdraw] chain=${chain} legacy EOA sponsorGas=false`)
    const legacy = await withTimeout(90_000, 'Withdraw', () => legacyClient.sendAssets({
      body: {
        share,
        chain: walletChain,
        to: body.toAddress,
        token: buildTokenArg(token),
        amount: body.amount,
        rpcUrl: tatumRpcUrl(chain, apiKey),
        sponsorGas: false,
      },
    }))
    const hash = legacy.transactionHash
    if (!hash) throw new Error('Withdraw did not return a transaction hash')
    return hash
  }

  const attempts: WithdrawAttempt[] = chain === 'bsc-mainnet'
    ? bscAaWithdrawAttempts(chain, apiKey)
    : [{ rpcUrl: tatumRpcUrl(chain, apiKey), sponsorGas: true, label: 'sponsored+tatum' }]

  let lastErr: unknown
  for (const attempt of attempts) {
    console.log(
      `[withdraw] chain=${chain} token=${token === 'NATIVE' ? 'native' : token.slice(0, 10)}… `
      + `aa=true ${attempt.label}`,
    )
    try {
      const result = await withTimeout(90_000, 'Withdraw', () => client.sendAssets({
        body: {
          share,
          chain: walletChain,
          to: body.toAddress,
          token: buildTokenArg(token),
          amount: body.amount,
          rpcUrl: attempt.rpcUrl,
          sponsorGas: attempt.sponsorGas,
        },
      }))
      const hash = result.transactionHash
      if (!hash) throw new Error('Withdraw did not return a transaction hash')
      return hash
    } catch (err) {
      lastErr = err
      console.warn(`[withdraw] ${attempt.label} failed:`, portalErrorText(err).slice(0, 240))
      if (!isBscPortalAaError(err) && chain !== 'bsc-mainnet') throw err
    }
  }

  throw lastErr ?? new Error('Withdraw failed')
}

export async function runWithdrawInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  body: WithdrawRequest
  walletAddress?: string
  onSuccess?: (transactionHash: string) => Promise<void>
}): Promise<void> {
  const { jobId, onSuccess, ...withdrawOpts } = opts
  try {
    const hash = await executeWithdraw(withdrawOpts)
    completeSwapJob(jobId, hash)
    if (onSuccess) {
      try {
        await onSuccess(hash)
      } catch (err) {
        console.warn(`[withdraw] job ${jobId.slice(0, 8)} onSuccess failed:`, err instanceof Error ? err.message : err)
      }
    }
    console.log(`[withdraw] job ${jobId.slice(0, 8)} ok ${hash.slice(0, 12)}…`)
  } catch (err) {
    const message = formatWithdrawError(err)
    failSwapJob(jobId, message)
    console.warn(`[withdraw] job ${jobId.slice(0, 8)} failed:`, message)
    if (err instanceof WalletsApiError && err.body != null) {
      console.warn(`[withdraw] job ${jobId.slice(0, 8)} portal:`, typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
    }
  }
}

export function formatWithdrawError(err: unknown): string {
  const gasHint = formatGasSponsorshipHint(err)
  const portal = portalErrorText(err)

  if (portal.includes('Alchemy URL not found') || portal.includes('TX_BUILD_FAILED')) {
    if (portal.includes('chainReferenceId 56') || portal.includes('eip155:56')) {
      return 'BNB Chain signing is not enabled on your Tatum Portal org (eip155:56). '
        + 'Ethereum works because its AA bundler is configured; BSC is not yet. '
        + 'Contact Tatum support and ask them to enable BSC account abstraction + gas policy in Portal Admin '
        + '(same setup as ethereum-mainnet). Bridge and other BSC signing will also fail until this is fixed.'
    }
    return 'Portal could not build this user operation — retry in a moment or contact support.'
  }
  if (portal.includes('insufficient funds') || portal.includes('insufficient balance')) {
    return 'Not enough native gas for this withdrawal — add a small amount of BNB/ETH on this chain and retry.'
  }

  if (err instanceof WalletsApiError) {
    const base = portal.slice(0, 400)
    return gasHint ? `${gasHint} (${base})` : base
  }
  const base = err instanceof Error ? err.message : 'Withdraw failed'
  return gasHint ? `${gasHint} (${base})` : base
}

export function walletChainForWithdraw(chain: string): WalletChain {
  return walletChainForId(chain)
}
