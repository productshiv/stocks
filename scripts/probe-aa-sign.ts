/**
 * Probe Portal AA + signing per chain (no app server required).
 *
 * Usage:
 *   TATUM_API_KEY=... npx tsx scripts/probe-aa-sign.ts
 *   TATUM_API_KEY=... npx tsx scripts/probe-aa-sign.ts --tx        # also try sendAssets (user op)
 *   TATUM_API_KEY=... PROBE_CLIENT_ID=... PROBE_SHARE=... npx tsx scripts/probe-aa-sign.ts
 *
 * Loads TATUM_API_KEY from .env.local when not set in the environment.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  TatumWalletsSdk,
  WalletChain,
  WalletsApiError,
  type ClientDetails,
} from '@tatumio/wallet-sdk'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

function loadEnvLocal() {
  const path = resolve(ROOT, '.env.local')
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const stripped = line.trim()
    if (!stripped || stripped.startsWith('#')) continue
    const eq = stripped.indexOf('=')
    if (eq <= 0) continue
    const key = stripped.slice(0, eq).trim()
    let val = stripped.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (process.env[key] == null) process.env[key] = val
  }
}

loadEnvLocal()

const CHAINS: Array<{ id: string; walletChain: WalletChain; chainId: number }> = [
  { id: 'ethereum-mainnet', walletChain: WalletChain.ETHEREUM_MAINNET, chainId: 1 },
  { id: 'bsc-mainnet', walletChain: WalletChain.BSC_MAINNET, chainId: 56 },
]

function tatumRpcUrl(chain: string, apiKey: string): string {
  const network: Record<string, string> = {
    'ethereum-mainnet': 'ethereum-mainnet',
    'bsc-mainnet': 'bsc-mainnet',
  }
  return `https://${network[chain] ?? chain}.gateway.tatum.io/${apiKey}`
}

function portalRpcUrl(walletChain: WalletChain): string {
  const [ns, ref] = walletChain.split(':')
  return `https://api.portalhq.io/rpc/v1/${ns}/${ref}`
}

function evmAddress(details: ClientDetails): string {
  const namespaces = details.metadata?.namespaces ?? {}
  for (const [, value] of Object.entries(namespaces)) {
    const addr = value?.address
    if (addr?.startsWith('0x') && addr.length === 42) return addr
  }
  for (const [, value] of Object.entries(namespaces)) {
    const curve = String(value?.curve ?? '').toLowerCase()
    const addr = value?.address
    if ((curve === 'secp256k1' || curve === '') && addr?.startsWith('0x')) return addr
  }
  const dump = JSON.stringify(namespaces, null, 2)
  throw new Error(`No 0x EVM address in client namespaces:\n${dump}`)
}

function siweMessage(address: string, chainId: number): string {
  const domain = 'stocks.productshiv.com'
  const nonce = `probe-${Date.now()}`
  return [
    `${domain} wants you to sign in with your Ethereum account:`,
    address,
    '',
    `URI: https://${domain}`,
    'Version: 1',
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${new Date().toISOString()}`,
  ].join('\n')
}

function errText(err: unknown): string {
  if (err instanceof WalletsApiError) {
    const body = err.body != null
      ? (typeof err.body === 'string' ? err.body : JSON.stringify(err.body))
      : ''
    return body ? `${err.message}: ${body}` : err.message
  }
  return err instanceof Error ? err.message : String(err)
}

interface ProbeRow {
  test: string
  chain: string
  ok: boolean
  ms: number
  detail?: string
  error?: string
}

async function markSharesStored(client: ReturnType<TatumWalletsSdk['initClient']>, details: ClientDetails) {
  const pairIds = (details.wallets ?? []).flatMap(w =>
    (w.signingSharePairs ?? []).flatMap(p => (p.id ? [p.id] : [])),
  )
  if (pairIds.length === 0) return
  await client.updateSigningSharePairs({
    body: { signingSharePairIds: pairIds, status: 'STORED_CLIENT' },
  })
}

async function probePersonalSign(opts: {
  client: ReturnType<TatumWalletsSdk['initClient']>
  share: string
  apiKey: string
  chain: typeof CHAINS[number]
  address: string
}): Promise<ProbeRow> {
  const start = Date.now()
  const message = siweMessage(opts.address, opts.chain.chainId)
  const hexMessage = `0x${Buffer.from(message, 'utf8').toString('hex')}`
  const rpcUrl = tatumRpcUrl(opts.chain.id, opts.apiKey)
  try {
    const result = await opts.client.sign({
      body: {
        method: 'personal_sign',
        params: [hexMessage, opts.address],
        share: opts.share,
        chainId: opts.chain.walletChain,
        to: opts.address,
        rpcUrl,
        sponsorGas: true,
      },
    })
    const sig = typeof result.data === 'string' ? result.data : JSON.stringify(result.data)
    return {
      test: 'personal_sign (SIWE)',
      chain: opts.chain.id,
      ok: Boolean(sig && sig.length > 10),
      ms: Date.now() - start,
      detail: `sig=${sig.slice(0, 18)}… rpc=tatum`,
    }
  } catch (err) {
    return {
      test: 'personal_sign (SIWE)',
      chain: opts.chain.id,
      ok: false,
      ms: Date.now() - start,
      error: errText(err).slice(0, 500),
    }
  }
}

async function probeSendAssets(opts: {
  client: ReturnType<TatumWalletsSdk['initClient']>
  share: string
  apiKey: string
  chain: typeof CHAINS[number]
  address: string
  sponsorGas: boolean
  rpcLabel: string
  rpcUrl: string
}): Promise<ProbeRow> {
  const start = Date.now()
  const label = `sendAssets native sponsorGas=${opts.sponsorGas} ${opts.rpcLabel}`
  try {
    const result = await opts.client.sendAssets({
      body: {
        share: opts.share,
        chain: opts.chain.walletChain,
        to: opts.address,
        token: 'NATIVE',
        amount: '0.000000001',
        rpcUrl: opts.rpcUrl,
        sponsorGas: opts.sponsorGas,
      },
    })
    return {
      test: label,
      chain: opts.chain.id,
      ok: Boolean(result.transactionHash),
      ms: Date.now() - start,
      detail: result.transactionHash?.slice(0, 22) ?? 'no hash',
    }
  } catch (err) {
    return {
      test: label,
      chain: opts.chain.id,
      ok: false,
      ms: Date.now() - start,
      error: errText(err).slice(0, 500),
    }
  }
}

async function probeGasSponsorshipApi(
  sdk: TatumWalletsSdk,
  chain: typeof CHAINS[number],
): Promise<ProbeRow> {
  const start = Date.now()
  try {
    const rows = await sdk.custodian.getGasSponsorshipChains({
      query: { chains: [chain.walletChain] },
    })
    const entry = Array.isArray(rows)
      ? rows.find(r => r.chainId === chain.walletChain) ?? rows[0]
      : null
    const limit = entry?.currentPeriod?.gasAllowanceLimit ?? '0'
    const usage = entry?.currentPeriod?.gasUsage ?? '0'
    return {
      test: 'custodian getGasSponsorshipChains',
      chain: chain.id,
      ok: true,
      ms: Date.now() - start,
      detail: `allowance=${limit} usage=${usage}`,
    }
  } catch (err) {
    return {
      test: 'custodian getGasSponsorshipChains',
      chain: chain.id,
      ok: false,
      ms: Date.now() - start,
      error: errText(err).slice(0, 500),
    }
  }
}

async function provisionAaWallet(sdk: TatumWalletsSdk) {
  console.log('\n[probe] Creating new AA client + wallet…')
  const created = await sdk.custodian.createClient({ body: { isAccountAbstracted: true } })
  if (!created.id || !created.clientApiKey) {
    throw new Error('createClient did not return id / clientApiKey')
  }
  const client = sdk.initClient({ token: created.clientApiKey })
  const shares = await client.generateWallet()
  const share = shares.SECP256K1?.share
  if (!share) throw new Error('generateWallet did not return SECP256K1 share')

  const details = await client.getClientDetails()
  await markSharesStored(client, details)
  const address = evmAddress(details)

  console.log(`[probe] clientId=${created.id}`)
  console.log(`[probe] address=${address}`)
  console.log(`[probe] isAccountAbstracted=${Boolean(details.isAccountAbstracted)}`)

  const session = await sdk.custodian.createClientSession({
    path: { clientId: created.id },
    body: { isAccountAbstracted: true },
  })
  const token = session.clientSessionToken ?? created.clientApiKey
  return {
    clientId: created.id,
    client: sdk.initClient({ token }),
    share,
    address,
    details,
  }
}

async function loadExistingWallet(sdk: TatumWalletsSdk, clientId: string, share: string) {
  console.log(`\n[probe] Using existing clientId=${clientId}`)
  const session = await sdk.custodian.createClientSession({
    path: { clientId },
    body: { isAccountAbstracted: true },
  })
  if (!session.clientSessionToken) throw new Error('createClientSession returned no token')
  const client = sdk.initClient({ token: session.clientSessionToken })
  const details = await client.getClientDetails()
  const address = evmAddress(details)
  console.log(`[probe] address=${address}`)
  console.log(`[probe] isAccountAbstracted=${Boolean(details.isAccountAbstracted)}`)
  return { clientId, client, share, address, details }
}

function printTable(rows: ProbeRow[]) {
  console.log('\n── Results ─────────────────────────────────────────────')
  for (const row of rows) {
    const status = row.ok ? 'PASS' : 'FAIL'
    console.log(`${status.padEnd(4)} ${row.chain.padEnd(18)} ${row.test} (${row.ms}ms)`)
    if (row.detail) console.log(`     ${row.detail}`)
    if (row.error) console.log(`     ${row.error}`)
  }
  console.log('────────────────────────────────────────────────────────\n')
}

async function main() {
  const apiKey = process.env.TATUM_API_KEY
  if (!apiKey) {
    console.error('Set TATUM_API_KEY or add it to .env.local')
    process.exit(1)
  }

  const withTx = process.argv.includes('--tx')
  const sdk = new TatumWalletsSdk({ apiKey, baseUrl: 'https://api.tatum.io' })
  const rows: ProbeRow[] = []

  const existingId = process.env.PROBE_CLIENT_ID
  const existingShare = process.env.PROBE_SHARE
  const wallet = existingId && existingShare
    ? await loadExistingWallet(sdk, existingId, existingShare)
    : await provisionAaWallet(sdk)

  for (const chain of CHAINS) {
    rows.push(await probeGasSponsorshipApi(sdk, chain))
    rows.push(await probePersonalSign({
      client: wallet.client,
      share: wallet.share,
      apiKey,
      chain,
      address: wallet.address,
    }))

    if (withTx) {
      rows.push(await probeSendAssets({
        client: wallet.client,
        share: wallet.share,
        apiKey,
        chain,
        address: wallet.address,
        sponsorGas: true,
        rpcLabel: 'tatum-rpc',
        rpcUrl: tatumRpcUrl(chain.id, apiKey),
      }))
      rows.push(await probeSendAssets({
        client: wallet.client,
        share: wallet.share,
        apiKey,
        chain,
        address: wallet.address,
        sponsorGas: false,
        rpcLabel: 'tatum-rpc',
        rpcUrl: tatumRpcUrl(chain.id, apiKey),
      }))
      rows.push(await probeSendAssets({
        client: wallet.client,
        share: wallet.share,
        apiKey,
        chain,
        address: wallet.address,
        sponsorGas: true,
        rpcLabel: 'portal-rpc',
        rpcUrl: portalRpcUrl(chain.walletChain),
      }))
    }
  }

  printTable(rows)

  const bscSign = rows.find(r => r.chain === 'bsc-mainnet' && r.test.startsWith('personal_sign'))
  const ethSign = rows.find(r => r.chain === 'ethereum-mainnet' && r.test.startsWith('personal_sign'))
  const bscSend = rows.find(r => r.chain === 'bsc-mainnet' && r.test.startsWith('sendAssets'))

  if (ethSign?.ok && !bscSign?.ok) {
    console.log('Interpretation: SIWE signing works on ETH but not BSC — chain-specific Portal signing config.')
  } else if (ethSign?.ok && bscSign?.ok && bscSend && !bscSend.ok) {
    console.log('Interpretation: SIWE works on both chains but sendAssets (user op) fails on BSC — bundler/Alchemy URL missing for eip155:56.')
  } else if (!ethSign?.ok) {
    console.log('Interpretation: Even ETH SIWE failed — check API key / custodian app / share.')
  }

  if (!existingId) {
    console.log(`New test wallet clientId=${wallet.clientId} (orphan — safe to ignore or delete in Tatum dashboard)`)
  }

  const anyFail = rows.some(r => !r.ok)
  process.exit(anyFail ? 1 : 0)
}

main().catch(err => {
  console.error('[probe] fatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})
