import {
  createContext, useContext, useState, useEffect, useCallback,
  type ReactNode,
} from 'react'
import { useAuth } from './AuthContext'
import { addToWatchlist, fetchWatchlist, removeFromWatchlist } from '../lib/api'

interface WatchlistState {
  symbols: Set<string>
  loading: boolean
  error: string
  isWatched: (symbol: string) => boolean
  toggle: (symbol: string) => Promise<void>
  refresh: () => Promise<void>
}

const WatchlistContext = createContext<WatchlistState>({
  symbols: new Set(),
  loading: false,
  error: '',
  isWatched: () => false,
  toggle: async () => {},
  refresh: async () => {},
})

export const useWatchlist = () => useContext(WatchlistContext)

export function WatchlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [symbols, setSymbols] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!user) {
      setSymbols(new Set())
      setError('')
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = await fetchWatchlist(user.sub)
      setSymbols(new Set(data.symbols))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load watchlist')
      setSymbols(new Set())
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => { void refresh() }, [refresh])

  const toggle = useCallback(async (symbol: string) => {
    if (!user) return
    const watched = symbols.has(symbol)
    setError('')
    try {
      const data = watched
        ? await removeFromWatchlist(user.sub, symbol)
        : await addToWatchlist(user.sub, symbol)
      setSymbols(new Set(data.symbols))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Watchlist update failed')
    }
  }, [user, symbols])

  const isWatched = useCallback((symbol: string) => symbols.has(symbol), [symbols])

  return (
    <WatchlistContext.Provider value={{ symbols, loading, error, isWatched, toggle, refresh }}>
      {children}
    </WatchlistContext.Provider>
  )
}
