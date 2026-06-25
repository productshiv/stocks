const RPC_NETWORK: Record<string, string> = {
  'base-mainnet': 'base-mainnet',
  'ethereum-mainnet': 'ethereum-mainnet',
  'arb-one-mainnet': 'arbitrum-one-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
}

export function tatumRpcUrl(chain: string, apiKey: string): string {
  const network = RPC_NETWORK[chain] ?? 'base-mainnet'
  return `https://${network}.gateway.tatum.io/${apiKey}`
}

/** Portal signing RPC — omit API key so sponsored txs route through Tatum's relayer, not direct broadcast. */
export function portalSignRpcUrl(chain: string): string {
  const network = RPC_NETWORK[chain] ?? 'base-mainnet'
  return `https://${network}.gateway.tatum.io`
}

function rpcUrl(chain: string, apiKey: string): string {
  return tatumRpcUrl(chain, apiKey)
}

async function ethCall(chain: string, apiKey: string, to: string, data: string): Promise<string> {
  const res = await fetch(rpcUrl(chain, apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to, data }, 'latest'],
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json() as { result?: string; error?: { message?: string } }
  if (json.error) throw new Error(json.error.message ?? 'eth_call failed')
  return json.result ?? '0x0'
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
  return BigInt(result)
}

export function erc20ApproveCalldata(spender: string, amountRaw: bigint): string {
  const amountHex = amountRaw.toString(16).padStart(64, '0')
  return `0x095ea7b3${padAddress(spender)}${amountHex}`
}

export async function waitForReceipt(
  chain: string,
  apiKey: string,
  txHash: string,
  timeoutMs = 90_000,
): Promise<void> {
  const url = rpcUrl(chain, apiKey)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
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
    if (json.result) {
      if (json.result.status === '0x0') throw new Error('Transaction reverted on chain')
      return
    }
    await new Promise(r => setTimeout(r, 2_000))
  }
  throw new Error('Timed out waiting for transaction confirmation')
}
