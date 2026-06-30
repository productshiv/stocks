import {
  type TatumWalletsSdk,
  type WalletChain,
  WalletsApiError,
} from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { ensureGasSponsorship, formatGasSponsorshipHint } from './gasSponsorship.js'
import { withTimeout } from './timeout.js'
import { tatumRpcUrl } from './evmRpc.js'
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

function buildTokenArg(token: string): string {
  return token === 'NATIVE' ? 'NATIVE' : token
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

  console.log(
    `[withdraw] chain=${chain} token=${token === 'NATIVE' ? 'native' : token.slice(0, 10)}… sponsorGas=true`,
  )

  const result = await withTimeout(90_000, 'Withdraw', () => client.sendAssets({
    body: {
      share,
      chain: walletChain,
      to: body.toAddress,
      token: buildTokenArg(token),
      amount: body.amount,
      rpcUrl: tatumRpcUrl(chain, apiKey),
      sponsorGas: true,
    },
  }))

  const hash = result.transactionHash
  if (!hash) throw new Error('Withdraw did not return a transaction hash')
  return hash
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

  if (portal.includes('insufficient funds') || portal.includes('insufficient balance')) {
    return 'Not enough balance for this withdrawal — check your token amount and try again.'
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
