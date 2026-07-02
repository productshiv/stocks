import { USDC_BY_CHAIN, USDT_BY_CHAIN, WETH_BY_CHAIN, resolveBridgeDestChain } from './chains.js'
import { getActiveChain } from './appSettings.js'
import { tokenDecimalsForBridge } from './bridge.js'
import { erc20BalanceRaw, erc20Decimals, nativeBalanceWei, rawToHuman } from './evmRpc.js'
import {
  type DepositAction,
  markDepositActionCompleted,
  markDepositActionReady,
} from './depositActions.js'

const NATIVE_ONLY = new Set(['BNB', 'ETH', 'POL', 'MATIC', 'MON'])

function tokenAddressFor(chain: string, symbol: string): string | null {
  const upper = symbol.toUpperCase()
  if (upper === 'USDC') return USDC_BY_CHAIN[chain] ?? null
  if (upper === 'USDT') return USDT_BY_CHAIN[chain] ?? null
  if (upper === 'WETH') return WETH_BY_CHAIN[chain] ?? null
  return null
}

export async function onChainBalanceHuman(opts: {
  chain: string
  symbol: string
  walletAddress: string
  apiKey: string
}): Promise<number> {
  const sym = opts.symbol.toUpperCase()
  if (NATIVE_ONLY.has(sym)) {
    const wei = await nativeBalanceWei(opts.chain, opts.apiKey, opts.walletAddress)
    return rawToHuman(wei, 18)
  }
  const token = tokenAddressFor(opts.chain, sym)
  if (!token) return 0
  const [raw, decimals] = await Promise.all([
    erc20BalanceRaw(opts.chain, opts.apiKey, token, opts.walletAddress),
    erc20Decimals(opts.chain, opts.apiKey, token).catch(() => tokenDecimalsForBridge(opts.chain, sym)),
  ])
  return rawToHuman(raw, decimals)
}

async function bridgeDestinationReceived(opts: {
  evmAddress: string
  apiKey: string
  expectedAmount: number
  destChain: string
}): Promise<boolean> {
  const destBal = await onChainBalanceHuman({
    chain: opts.destChain,
    symbol: 'USDC',
    walletAddress: opts.evmAddress,
    apiKey: opts.apiKey,
  })
  const minReceived = Math.max(0.01, opts.expectedAmount * 0.85)
  return destBal >= minReceived
}

/** Close stale prompts; advance bridging → completed when BSC USDC arrives. */
export async function reconcileDepositActions(opts: {
  evmAddress: string
  apiKey: string
  actions: DepositAction[]
}): Promise<DepositAction[]> {
  if (!opts.apiKey || opts.actions.length === 0) return opts.actions

  const remaining: DepositAction[] = []
  for (const action of opts.actions) {
    try {
      const expected = parseFloat(action.amount)

      if (action.status === 'bridging') {
        const destChain = resolveBridgeDestChain({
          sourceChain: action.sourceChain,
          destChain: action.destChain,
          activeChain: getActiveChain(),
        })
        const arrived = await bridgeDestinationReceived({
          evmAddress: opts.evmAddress,
          apiKey: opts.apiKey,
          expectedAmount: expected,
          destChain,
        })
        if (arrived) {
          await markDepositActionCompleted(action.id)
          continue
        }
        remaining.push({
          ...action,
          message: action.message
            ?? `Moving ~${action.amount} ${action.symbol} to ${destChain.replace('-mainnet', '')}…`,
        })
        continue
      }

      const balance = await onChainBalanceHuman({
        chain: action.sourceChain,
        symbol: action.symbol,
        walletAddress: opts.evmAddress,
        apiKey: opts.apiKey,
      })
      const dust = Math.max(0.0001, expected * 0.02)
      if (balance <= dust) {
        await markDepositActionCompleted(action.id)
        continue
      }
      if (action.status === 'failed') {
        await markDepositActionReady(action.id)
        remaining.push({ ...action, status: 'ready' })
        continue
      }
    } catch (err) {
      console.warn(
        `[deposits] reconcile skip ${action.id}:`,
        err instanceof Error ? err.message : err,
      )
    }
    remaining.push(action)
  }
  return remaining
}

export async function checkLocalBridgeProgress(opts: {
  evmAddress: string
  apiKey: string
  amount: string
  destChain?: string | null
  sourceChain?: string | null
}): Promise<{ complete: boolean; destUsdcBalance: number }> {
  const expected = parseFloat(opts.amount)
  const destChain = resolveBridgeDestChain({
    sourceChain: opts.sourceChain ?? getActiveChain(),
    destChain: opts.destChain,
    activeChain: getActiveChain(),
  })
  const destUsdcBalance = await onChainBalanceHuman({
    chain: destChain,
    symbol: 'USDC',
    walletAddress: opts.evmAddress,
    apiKey: opts.apiKey,
  })
  const minReceived = Math.max(0.01, expected * 0.85)
  return { complete: destUsdcBalance >= minReceived, destUsdcBalance }
}
