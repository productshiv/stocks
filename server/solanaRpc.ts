export function tatumSolanaRpcUrl(apiKey: string): string {
  return `https://solana-mainnet.gateway.tatum.io/${apiKey}`
}

async function solanaRpc<T>(apiKey: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(tatumSolanaRpcUrl(apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json() as { result?: T; error?: { message?: string } }
  if (json.error) throw new Error(json.error.message ?? `${method} failed`)
  return json.result as T
}

export async function solanaLamportsBalance(apiKey: string, address: string): Promise<bigint> {
  const result = await solanaRpc<{ value: number }>(apiKey, 'getBalance', [address])
  return BigInt(result?.value ?? 0)
}
