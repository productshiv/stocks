import { useState, useEffect, useCallback, useMemo } from 'react'
import { fetchDepositActions, checkBridgeProgress } from '../lib/api'
import { loadBridgeProgress, clearBridgeProgress, type BridgeProgress } from '../lib/bridgeProgress'
import { DEPOSIT_REFRESH_EVENT, BRIDGE_PROGRESS_EVENT, dispatchDepositRefresh } from '../lib/depositEvents'
import { chainLabel } from '../lib/chains'
import { useAppConfig } from '../contexts/ConfigContext'
import type { DepositAction } from '../types'

export interface BridgeProgressItem {
  id: string
  sourceChain: string
  destChain?: string
  symbol: string
  amount: string
  sourceTxHash: string | null
  message: string
  startedAt: string
}

export function useBridgeProgress(evmAddress: string | undefined) {
  const { activeChain } = useAppConfig()
  const [actions, setActions] = useState<DepositAction[]>([])
  const [local, setLocal] = useState<BridgeProgress | null>(() => loadBridgeProgress())
  const [destUsdcBalance, setDestUsdcBalance] = useState<number | null>(null)

  const refreshActions = useCallback(async (): Promise<DepositAction[]> => {
    if (!evmAddress) {
      setActions([])
      return []
    }
    try {
      const data = await fetchDepositActions(evmAddress)
      setActions(data.actions)
      return data.actions
    } catch {
      setActions([])
      return []
    }
  }, [evmAddress])

  const bridgingActions = useMemo(
    () => actions.filter(a => a.status === 'bridging'),
    [actions],
  )

  const items = useMemo((): BridgeProgressItem[] => {
    const fromServer = bridgingActions.map(a => ({
      id: `action-${a.id}`,
      sourceChain: a.sourceChain,
      destChain: a.destChain ?? undefined,
      symbol: a.symbol,
      amount: a.amount,
      sourceTxHash: a.bridgeSourceTx ?? null,
      message: a.message ?? `Moving ~${a.amount} ${a.symbol} to ${chainLabel(a.destChain ?? activeChain)}…`,
      startedAt: a.updatedAt,
    }))
    if (!local) return fromServer
    const duped = fromServer.some(
      s => s.sourceTxHash && local.sourceTxHash && s.sourceTxHash === local.sourceTxHash,
    )
    if (duped) return fromServer
    return [
      ...fromServer,
      {
        id: 'local',
        sourceChain: local.sourceChain,
        destChain: local.destChain,
        symbol: local.symbol,
        amount: local.amount,
        sourceTxHash: local.sourceTxHash,
        message: `Moving ~${local.amount} ${local.symbol} to ${chainLabel(local.destChain ?? activeChain)}…`,
        startedAt: local.startedAt,
      },
    ]
  }, [bridgingActions, local, activeChain])

  const isActive = items.length > 0

  const poll = useCallback(async () => {
    const list = await refreshActions()
    const progress = loadBridgeProgress()
    setLocal(progress)
    if (!evmAddress) return

    const amount = progress?.amount ?? list.find(a => a.status === 'bridging')?.amount
    const destChain = progress?.destChain ?? list.find(a => a.status === 'bridging')?.destChain
    const sourceChain = progress?.sourceChain ?? list.find(a => a.status === 'bridging')?.sourceChain
    if (!amount) {
      if (progress) clearBridgeProgress()
      setLocal(null)
      return
    }

    try {
      const result = await checkBridgeProgress(evmAddress, amount, {
        destChain: destChain ?? undefined,
        sourceChain: sourceChain ?? undefined,
      })
      setDestUsdcBalance(result.destUsdcBalance)
      if (result.complete) {
        clearBridgeProgress()
        setLocal(null)
        dispatchDepositRefresh()
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [evmAddress, refreshActions])

  useEffect(() => { void refreshActions() }, [refreshActions])

  useEffect(() => {
    if (!evmAddress) return
    const ms = isActive ? 5_000 : 15_000
    const id = setInterval(() => { void poll() }, ms)
    return () => clearInterval(id)
  }, [evmAddress, isActive, poll])

  useEffect(() => {
    if (!evmAddress) return
    const onEvent = () => { void poll() }
    window.addEventListener(DEPOSIT_REFRESH_EVENT, onEvent)
    window.addEventListener(BRIDGE_PROGRESS_EVENT, onEvent)
    return () => {
      window.removeEventListener(DEPOSIT_REFRESH_EVENT, onEvent)
      window.removeEventListener(BRIDGE_PROGRESS_EVENT, onEvent)
    }
  }, [evmAddress, poll])

  return { items, isActive, destUsdcBalance, refresh: poll }
}
