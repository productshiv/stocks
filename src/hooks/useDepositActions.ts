import { useState, useEffect, useCallback } from 'react'
import { fetchDepositActions } from '../lib/api'
import { DEPOSIT_REFRESH_EVENT } from '../lib/depositEvents'
import type { DepositAction } from '../types'

export function useDepositActions(evmAddress: string | undefined) {
  const [actions, setActions] = useState<DepositAction[]>([])
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (!evmAddress) {
      setActions([])
      return
    }
    setLoading(true)
    try {
      const data = await fetchDepositActions(evmAddress)
      setActions(data.actions)
    } catch {
      setActions([])
    } finally {
      setLoading(false)
    }
  }, [evmAddress])

  useEffect(() => { void refresh() }, [refresh])

  useEffect(() => {
    if (!evmAddress) return
    const id = setInterval(() => { void refresh() }, 15_000)
    return () => clearInterval(id)
  }, [evmAddress, refresh])

  useEffect(() => {
    if (!evmAddress) return
    const onDeposit = () => { void refresh() }
    window.addEventListener(DEPOSIT_REFRESH_EVENT, onDeposit)
    return () => window.removeEventListener(DEPOSIT_REFRESH_EVENT, onDeposit)
  }, [evmAddress, refresh])

  return { actions, loading, refresh }
}
