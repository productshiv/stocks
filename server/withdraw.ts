import {
  type Eip155TransactionResult,
  type TatumWalletsSdk,
  type WalletChain,
  WalletsApiError,
} from '@tatumio/wallet-sdk'
import { mintLegacySigningToken, resolveClientSigningToken } from './walletRehydrate.js'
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
import { executeBscBundlerWithdraw, pimlicoBundlerConfigured } from './bscBundlerWithdraw.js'

export interface WithdrawRequest {
  chain: string
  token: string
  amount: string
  toAddress: string
}

/** ~0.00001 BNB — enough for a typical ERC-20 transfer on BSC. */
const MIN_BNB_WEI = 10_000_000_000_000n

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

function parseTxHash(data: unknown): string {
  const hash = typeof data === 'string' ? data : String(data ?? '')
  return hash.replace(/^"(.*)"$/, '$1')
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

async function signBuiltBscTx(opts: {
  client: ReturnType<TatumWalletsSdk['initClient']>
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  built: Eip155TransactionResult
  label: string
}): Promise<string> {
  const tx = opts.built.transaction
  if (!tx?.to) throw new Error('Portal did not build a withdrawal transaction')

  const normalized = {
    to: tx.to,
    data: tx.data?.startsWith('0x') ? tx.data : `0x${tx.data ?? ''}`,
    value: tx.value ?? '0',
    chainId: 56,
  }
  const txParams = toPortalEthSignParams(normalized)
  const rpcUrl = portalSignRpcUrl(opts.chain, opts.apiKey)

  const result = await withTimeout(90_000, opts.label, () => opts.client.sign({
    body: {
      method: 'eth_sendTransaction',
      params: txParams,
      share: opts.share,
      chainId: opts.walletChain,
      to: txParams.to,
      rpcUrl,
      sponsorGas: false,
    },
  }))

  const transactionHash = parseTxHash(result.data)
  if (!transactionHash || transactionHash === '0x' || transactionHash.length < 10) {
    throw new Error('Withdraw did not return a transaction hash')
  }
  await waitForReceipt(opts.chain, opts.apiKey, transactionHash, 90_000)
  return transactionHash
}

async function signManualBscTx(opts: {
  client: ReturnType<TatumWalletsSdk['initClient']>
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  token: string
  body: WithdrawRequest
  label: string
}): Promise<string> {
  let tx
  if (opts.token === 'NATIVE') {
    const valueWei = humanAmountToRaw(opts.body.amount, 18)
    tx = { to: opts.body.toAddress, data: '0x', value: valueWei.toString(), chainId: 56 }
  } else {
    const decimals = await erc20Decimals(opts.chain, opts.apiKey, opts.token)
    const amountRaw = humanAmountToRaw(opts.body.amount, decimals)
    tx = {
      to: opts.token,
      data: erc20TransferCalldata(opts.body.toAddress, amountRaw),
      value: '0',
      chainId: 56,
    }
  }

  const txParams = toPortalEthSignParams(tx)
  const rpcUrl = portalSignRpcUrl(opts.chain, opts.apiKey)

  const result = await withTimeout(90_000, opts.label, () => opts.client.sign({
    body: {
      method: 'eth_sendTransaction',
      params: txParams,
      share: opts.share,
      chainId: opts.walletChain,
      to: txParams.to,
      rpcUrl,
      sponsorGas: false,
    },
  }))

  const transactionHash = parseTxHash(result.data)
  if (!transactionHash || transactionHash === '0x' || transactionHash.length < 10) {
    throw new Error('Withdraw did not return a transaction hash')
  }
  await waitForReceipt(opts.chain, opts.apiKey, transactionHash, 90_000)
  return transactionHash
}

async function tryBscWithdrawWithToken(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  apiKey: string
  walletAddress: string
  token: string
  body: WithdrawRequest
  signingToken: string
  mode: 'legacy' | 'aa'
}): Promise<string> {
  const { walletChain, chain, share, apiKey, token, body, signingToken, mode } = opts
  const client = opts.sdk.initClient({ token: signingToken })
  const tokenArg = buildTokenArg(token)
  const legacy = mode === 'legacy'

  console.log(`[withdraw] BSC attempt mode=${mode} token=${tokenArg.slice(0, 10)}… sponsorGas=false`)

  const manual = () => signManualBscTx({
    client,
    walletChain,
    chain,
    share,
    apiKey,
    token,
    body,
    label: `Withdraw (${mode} manual)`,
  })

  const sendAssets = async () => {
    const hash = await client.sendAssets({
      body: {
        share,
        chain: walletChain,
        to: body.toAddress,
        token: tokenArg,
        amount: body.amount,
        rpcUrl: tatumRpcUrl(chain, apiKey),
        sponsorGas: false,
      },
    }).then(r => {
      const h = r.transactionHash
      if (!h) throw new Error('Withdraw did not return a transaction hash')
      return h
    })
    await waitForReceipt(chain, apiKey, hash, 90_000)
    return hash
  }

  const buildAndSign = async () => {
    const built = await client.buildTransaction({
      path: { chain: walletChain },
      body: {
        to: body.toAddress,
        token: tokenArg,
        amount: body.amount,
      },
    }) as Eip155TransactionResult
    return signBuiltBscTx({
      client,
      walletChain,
      chain,
      share,
      apiKey,
      built,
      label: `Withdraw (${mode} build)`,
    })
  }

  const steps = legacy
    ? [
        { name: 'manual', run: manual },
        { name: 'sendAssets', run: sendAssets },
        { name: 'buildTransaction', run: buildAndSign },
      ]
    : [
        { name: 'sendAssets', run: sendAssets },
        { name: 'buildTransaction', run: buildAndSign },
        { name: 'manual', run: manual },
      ]

  let lastErr: unknown
  for (const step of steps) {
    try {
      return await step.run()
    } catch (err) {
      lastErr = err
      console.warn(`[withdraw] BSC ${step.name} (${mode}) failed:`, portalErrorText(err).slice(0, 200))
    }
  }

  throw lastErr ?? new Error('BNB Chain withdrawal failed')
}

/** BSC: Pimlico userOp (AA wallets) or legacy Portal EOA session. */
async function executeBscWithdraw(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  ed25519Share?: string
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

  const aaToken = await resolveClientSigningToken(sdk, record)
  const details = await sdk.initClient({ token: aaToken }).getClientDetails()
  const isAa = Boolean(details.isAccountAbstracted)

  if (isAa) {
    if (!opts.ed25519Share) {
      throw new Error('Unlock your wallet with password and retry (both signing shares are required on BNB Chain).')
    }
    if (!pimlicoBundlerConfigured()) {
      throw new Error(
        'Your funds are on a BNB Chain smart wallet. Portal\'s BSC signing relay is not enabled — '
        + 'set PIMLICO_API_KEY on the server, or use Export private key → Rescue USDC.',
      )
    }
    console.log(`[withdraw] BSC AA smart-wallet → Pimlico bundler + Tatum RPC bnb=${Number(bnb) / 1e18}`)
    return executeBscBundlerWithdraw({
      sdk,
      clientId: record.id,
      secp256k1SigningShare: share,
      ed25519SigningShare: opts.ed25519Share,
      smartWalletAddress: walletAddress,
      token,
      toAddress: body.toAddress,
      amount: body.amount,
      apiKey,
    })
  }

  console.log(`[withdraw] BSC legacy EOA bnb=${Number(bnb) / 1e18} wallet=${walletAddress.slice(0, 10)}…`)

  const legacyToken = await mintLegacySigningToken(sdk, record.id)
  try {
    return await tryBscWithdrawWithToken({
      sdk,
      record,
      walletChain,
      chain,
      share,
      apiKey,
      walletAddress,
      token,
      body,
      signingToken: legacyToken,
      mode: 'legacy',
    })
  } catch (legacyErr) {
    console.warn('[withdraw] BSC legacy EOA path failed:', portalErrorText(legacyErr).slice(0, 240))
    throw legacyErr
  }
}

export async function executeWithdraw(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  share: string
  ed25519Share?: string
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

  // BSC uses self-pay gas (your BNB balance) — not the Portal AA gasless bundler.
  if (chain === 'bsc-mainnet') {
    return executeBscWithdraw({
      sdk,
      record,
      walletChain,
      chain,
      share,
      ed25519Share: opts.ed25519Share,
      apiKey,
      walletAddress,
      token,
      body,
    })
  }

  const signingToken = await resolveClientSigningToken(sdk, record)
  const client = sdk.initClient({ token: signingToken })
  const details = await client.getClientDetails()
  if (!details.isAccountAbstracted) {
    throw new Error(
      'This wallet was created before gasless mode (isAccountAbstracted is false). '
      + 'Upgrade your wallet to use account abstraction.',
    )
  }

  console.log(
    `[withdraw] chain=${chain} token=${token === 'NATIVE' ? 'native' : token.slice(0, 10)}… sponsorGas=true aa=true`,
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
  ed25519Share?: string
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
    return 'BNB Chain smart-wallet signing is not available via Portal (no BSC bundler). '
      + 'The server should use Pimlico + Tatum RPC — ensure PIMLICO_API_KEY is set, or Export private key → Rescue USDC.'
  }
  if (portal.includes('insufficient funds') || portal.includes('insufficient balance')) {
    return 'Not enough BNB to cover gas for this withdrawal — your token balance is fine, but add a bit more BNB.'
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
