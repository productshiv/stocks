import { useState, useEffect, useRef, useCallback } from 'react'
import { fetchStocks } from '../lib/api'
import type { Stock } from '../types'

export function useStocks(pollMs = 30_000) {
  const [stocks, setStocks] = useState<Stock[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [flashMap, setFlashMap] = useState<Record<string, 'gain' | 'loss'>>({})
  const prevPrices = useRef<Record<string, number>>({})

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchStocks()
      const next = data.stocks

      const flashes: Record<string, 'gain' | 'loss'> = {}
      next.forEach(s => {
        if (s.price !== null) {
          const old = prevPrices.current[s.symbol]
          if (old !== undefined && old !== s.price) {
            flashes[s.symbol] = s.price > old ? 'gain' : 'loss'
          }
        }
      })
      if (Object.keys(flashes).length > 0) {
        setFlashMap(flashes)
        setTimeout(() => setFlashMap({}), 700)
      }
      prevPrices.current = Object.fromEntries(
        next.filter(s => s.price !== null).map(s => [s.symbol, s.price as number]),
      )
      setStocks(next)
      setLastRefresh(new Date())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load market data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const id = setInterval(() => { void load() }, pollMs)
    return () => clearInterval(id)
  }, [load, pollMs])

  return { stocks, loading, error, lastRefresh, flashMap, reload: load }
}
