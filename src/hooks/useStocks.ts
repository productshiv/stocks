import { useState, useEffect, useRef, useCallback } from 'react'
import { fetchStocks } from '../lib/api'
import type { Stock } from '../types'

export function useStocks(pollMs = 45_000) {
  const [stocks, setStocks] = useState<Stock[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [flashMap, setFlashMap] = useState<Record<string, 'gain' | 'loss'>>({})
  const prevPrices = useRef<Record<string, number>>({})
  const hasLoaded = useRef(false)

  const load = useCallback(async (background = false) => {
    if (!background && !hasLoaded.current) setLoading(true)
    if (!background) setError('')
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
      setLastRefresh(data.updatedAt ? new Date(data.updatedAt) : new Date())
      hasLoaded.current = true
    } catch (err) {
      if (!background || !hasLoaded.current) {
        setError(err instanceof Error ? err.message : 'Failed to load market data')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load(false) }, [load])
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | null = null

    const start = () => {
      if (id != null) return
      id = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return
        void load(true)
      }, pollMs)
    }
    const stop = () => {
      if (id == null) return
      clearInterval(id)
      id = null
    }

    const onVisibility = () => {
      if (document.hidden) {
        stop()
      } else {
        void load(true)
        start()
      }
    }

    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [load, pollMs])

  return { stocks, loading, error, lastRefresh, flashMap, reload: () => load(false) }
}
