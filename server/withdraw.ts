import { type TatumWalletsSdk, type WalletChain, WalletsApiError } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { ensureGasSponsorship, formatGasSponsorshipHint } from './gasSponsorship.js'
import { withTimeout } from './timeout.js'
import {
  erc20Decimals,
  erc20TransferCalldata,
  humanAmountToRaw,
  nativeBalanceWei,
  portalSignRpcUrl,
  tatumRpcUrl,
  waitForReceipt,
} from './evmRpc.js'
import { walletChainForId } from './walletChains.js'
import { USDC_BY_CHAIN, USDT_BY_CHAIN, WETH_BY_CHAIN } from './chains.js'
import { STOCKS } from './stocks.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'
import { toPortalEthSignParams } from './swapNormalize.js'

/** BSC gasless AA is not supported by Tatum Portal — user pays BNB via eth_sendTransaction. */
const BSC_SPONSOR_GAS = false
/** ~0.00001 BNB — enough for a typical ERC-20 transfer on BSC. */
const MIN_BNB_WEI = 10_000_000_000_000n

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
    ?? record.addresses?.['ethereum-mainnet']
    ?? record.addresses?.['bsc-mainnet']
    ?? ''
}

function parseTxHash(data: unknown): string {
  const hash = typeof data === 'string' ? data : String(data ?? '')
  return hash.replace(/^"(.*)"$/, '$1')
}

/** BSC: build ERC-20 / native transfer and sign with user-paid BNB (not sendAssets AA path). */
async function executeBscWithdraw(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  walletAddress: string
  token: string
  body: WithdrawRequest
}): Promise<string> {
  const { sdk, record, walletChain, chain, share, apiKey, walletAddress, token, body } = opts

  const bnb = await nativeBalanceWei(chain, apiKey, walletAddress)
  if (bnb < MIN_BNB_WEI) {
    const have = Number(bnb) / 1e18
    throw new Error(
      `Not enough BNB for gas — you have ${have.toFixed(6)} BNB but need about 0.00001 BNB. `
      + 'Send a little more BNB to your wallet on BNB Chain, then retry.',
    )
  }

  const signingToken = await resolveClientSigningToken(sdk, record)
  const client = sdk.initClient({ token: signingToken })

  let tx
  if (token === 'NATIVE') {
    const valueWei = humanAmountToRaw(body.amount, 18)
    tx = { to: body.toAddress, data: '0x', value: valueWei.toString(), chainId: 56 }
  } else {
    const decimals = await erc20Decimals(chain, apiKey, token)
    const amountRaw = humanAmountToRaw(body.amount, decimals)
    tx = {
      to: token,
      data: erc20TransferCalldata(body.toAddress, amountRaw),
      value: '0',
      chainId: 56,
    }
  }

  const txParams = toPortalEthSignParams(tx)
  const rpcUrl = portalSignRpcUrl(chain, apiKey)

  console.log(
    `[withdraw] BSC direct sign to=${txParams.to.slice(0, 10)}… sponsorGas=false bnb=${Number(bnb) / 1e18}`,
  )

  const result = await withTimeout(90_000, 'Withdraw', () => client.sign({
    body: {
      method: 'eth_sendTransaction',
      params: txParams,
      share,
      chainId: walletChain,
      to: txParams.to,
      rpcUrl,
      sponsorGas: false,
    },
  }))

  const transactionHash = parseTxHash(result.data)
  if (!transactionHash || transactionHash === '0x' || transactionHash.length < 10) {
    throw new Error('Withdraw did not return a transaction hash')
  }

  await waitForReceipt(chain, apiKey, transactionHash, 90_000)
  return transactionHash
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

  if (chain === 'bsc-mainnet' && !BSC_SPONSOR_GAS) {
    return executeBscWithdraw({
      sdk,
      record,
      walletChain,
      chain,
      share,
      apiKey,
      walletAddress,
      token,
      body,
    })
  }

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
      token,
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
  }
}

export function formatWithdrawError(err: unknown): string {
  const gasHint = formatGasSponsorshipHint(err)
  if (err instanceof WalletsApiError) {
    const detail = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    const base = detail ? `${err.message}: ${detail.slice(0, 400)}` : err.message
    if (base.includes('Alchemy URL not found') || base.includes('TX_BUILD_FAILED')) {
      return 'Could not sign your withdrawal on BNB Chain — try again in a moment, or withdraw on Base/Ethereum (gas sponsored).'
    }
    if (base.includes('insufficient funds') || base.includes('insufficient balance')) {
      return 'Not enough BNB to cover gas for this withdrawal — your token balance is fine, but add a bit more BNB.'
    }
    return gasHint ? `${gasHint} (${base})` : base
  }
  const base = err instanceof Error ? err.message : 'Withdraw failed'
  return gasHint ? `${gasHint} (${base})` : base
}

export function walletChainForWithdraw(chain: string): WalletChain {
  return walletChainForId(chain)
}
