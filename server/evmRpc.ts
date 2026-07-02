import { walletChainForId } from './walletChains.js'

const RPC_NETWORK: Record<string, string> = {
  'bsc-mainnet': 'bsc-mainnet',
  'base-mainnet': 'base-mainnet',
  'ethereum-mainnet': 'ethereum-mainnet',
  'arb-one-mainnet': 'arbitrum-one-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
  'monad-mainnet': 'monad-mainnet',
}

export function tatumRpcUrl(chain: string, apiKey: string): string {
  const network = RPC_NETWORK[chain] ?? 'bsc-mainnet'
  return `https://${network}.gateway.tatum.io/${apiKey}`
}

/** Portal-managed RPC for AA user-op builder (bundler). */
export function portalRpcUrl(chain: string): string {
  const walletChain = walletChainForId(chain)
  if (walletChain.startsWith('eip155:')) {
    const [ns, ref] = walletChain.split(':')
    return `https://api.portalhq.io/rpc/v1/${ns}/${ref}`
  }
  return `https://api.portalhq.io/rpc/v1/${walletChain.replace(':', '/')}`
}

/** Portal enclave sign/sendAssets — Tatum gateway (same as working Ethereum path). */
export function portalSignRpcUrl(chain: string, apiKey: string): string {
  return tatumRpcUrl(chain, apiKey)
}

function rpcUrl(chain: string, apiKey: string): string {
  return tatumRpcUrl(chain, apiKey)
}

async function rpcRequest<T>(chain: string, apiKey: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(rpcUrl(chain, apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json() as { result?: T; error?: { message?: string } }
  if (json.error) throw new Error(json.error.message ?? `${method} failed`)
  return json.result as T
}

async function ethCall(chain: string, apiKey: string, to: string, data: string): Promise<string> {
  const result = await rpcRequest<string>(chain, apiKey, 'eth_call', [{ to, data }, 'latest'])
  return result ?? '0x0'
}

const decimalsCache = new Map<string, number>()

export function rawToHuman(raw: bigint, decimals: number): number {
  if (raw === 0n) return 0
  const base = 10n ** BigInt(decimals)
  const whole = raw / base
  const frac = raw % base
  if (frac === 0n) return Number(whole)
  return Number(whole) + Number(frac) / Number(base)
}

function parseUintHex(hex: string | undefined | null): bigint {
  if (!hex || hex === '0x' || hex === '0X') return 0n
  return BigInt(hex)
}

export async function nativeBalanceWei(chain: string, apiKey: string, address: string): Promise<bigint> {
  const hex = await rpcRequest<string>(chain, apiKey, 'eth_getBalance', [address, 'latest'])
  return parseUintHex(hex)
}

export async function erc20BalanceRaw(
  chain: string,
  apiKey: string,
  token: string,
  owner: string,
): Promise<bigint> {
  const data = `0x70a08231${padAddress(owner)}`
  const result = await ethCall(chain, apiKey, token, data)
  return parseUintHex(result)
}

export async function erc20Decimals(chain: string, apiKey: string, token: string): Promise<number> {
  const key = `${chain}:${token.toLowerCase()}`
  const cached = decimalsCache.get(key)
  if (cached != null) return cached
  const result = await ethCall(chain, apiKey, token, '0x313ce567')
  // Proxy tokens (e.g. Ondo beacon proxies) sometimes return empty/0x0 for decimals().
  // Never treat a missing/zero/out-of-range answer as 0 decimals — that would leave
  // balances un-scaled (raw wei). Fall back to the ERC-20 default of 18.
  let decimals: number
  try {
    decimals = Number(parseUintHex(result))
  } catch {
    decimals = 0
  }
  if (!Number.isFinite(decimals) || decimals <= 0 || decimals > 36) decimals = 18
  decimalsCache.set(key, decimals)
  return decimals
}

function padAddress(addr: string): string {
  return addr.toLowerCase().replace('0x', '').padStart(64, '0')
}

export async function erc20Allowance(
  chain: string,
  apiKey: string,
  token: string,
  owner: string,
  spender: string,
): Promise<bigint> {
  const data = `0xdd62ed3e${padAddress(owner)}${padAddress(spender)}`
  const result = await ethCall(chain, apiKey, token, data)
  return parseUintHex(result)
}

export function erc20ApproveCalldata(spender: string, amountRaw: bigint): string {
  const amountHex = amountRaw.toString(16).padStart(64, '0')
  return `0x095ea7b3${padAddress(spender)}${amountHex}`
}

export function erc20TransferCalldata(to: string, amountRaw: bigint): string {
  const amountHex = amountRaw.toString(16).padStart(64, '0')
  return `0xa9059cbb${padAddress(to)}${amountHex}`
}

/** Parse a human decimal amount string into token base units. */
export function humanAmountToRaw(amount: string, decimals: number): bigint {
  const trimmed = amount.trim()
  if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) throw new Error('Invalid amount')
  const [whole, frac = ''] = trimmed.split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0')
}

export async function estimateEvmGasFee(
  chain: string,
  apiKey: string,
  tx: { from: string; to: string; data?: string; value?: string },
): Promise<{ gasLimit: bigint; gasPrice: bigint; feeWei: bigint; feeNative: number }> {
  const gasHex = await rpcRequest<string>(chain, apiKey, 'eth_estimateGas', [{
    from: tx.from,
    to: tx.to,
    data: tx.data ?? '0x',
    value: tx.value ?? '0x0',
  }])
  const gasLimit = parseUintHex(gasHex)
  const gasPriceHex = await rpcRequest<string>(chain, apiKey, 'eth_gasPrice', [])
  const gasPrice = parseUintHex(gasPriceHex)
  const feeWei = gasLimit * gasPrice
  return { gasLimit, gasPrice, feeWei, feeNative: rawToHuman(feeWei, 18) }
}

export async function simulateTransaction(
  chain: string,
  apiKey: string,
  from: string,
  tx: { to: string; data: string; value: string },
): Promise<void> {
  const data = tx.data.startsWith('0x') ? tx.data : `0x${tx.data}`
  const value = tx.value === '0' ? '0x0' : `0x${BigInt(tx.value).toString(16)}`
  await rpcRequest(chain, apiKey, 'eth_call', [{ from, to: tx.to, data, value }, 'latest'])
}

export async function waitForPredicate(
  predicate: () => Promise<boolean>,
  timeoutMs: number,
  intervalMs = 2_000,
  errorMessage = 'Timed out waiting for confirmation',
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise(r => setTimeout(r, intervalMs))
  }
  throw new Error(errorMessage)
}

async function fetchReceipt(
  chain: string,
  apiKey: string,
  txHash: string,
): Promise<{ status?: string } | null> {
  const urls = [rpcUrl(chain, apiKey), `https://${RPC_NETWORK[chain] ?? 'bsc-mainnet'}.gateway.tatum.io`]
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getTransactionReceipt',
          params: [txHash],
        }),
        signal: AbortSignal.timeout(15_000),
      })
      const json = await res.json() as { result?: { status?: string } | null }
      if (json.result) return json.result
    } catch {
      // try next RPC
    }
  }
  return null
}

export async function waitForReceipt(
  chain: string,
  apiKey: string,
  txHash: string,
  timeoutMs = 90_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const receipt = await fetchReceipt(chain, apiKey, txHash)
    if (receipt) {
      if (receipt.status === '0x0') throw new Error('Transaction reverted on chain')
      return
    }
    await new Promise(r => setTimeout(r, 2_000))
  }
  throw new Error('Timed out waiting for transaction confirmation')
}
