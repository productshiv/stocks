import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'
import type { Stock } from '../types'

interface UIContextValue {
  search: string
  setSearch: (s: string) => void
  selectedStock: Stock | null
  openStock: (stock: Stock) => void
  goBack: () => void
}

const UIContext = createContext<UIContextValue | null>(null)

export function UIProvider({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState('')
  const [selectedStock, setSelectedStock] = useState<Stock | null>(null)

  const openStock = useCallback((stock: Stock) => setSelectedStock(stock), [])
  const goBack = useCallback(() => setSelectedStock(null), [])

  return (
    <UIContext.Provider value={{ search, setSearch, selectedStock, openStock, goBack }}>
      {children}
    </UIContext.Provider>
  )
}

export function useUI(): UIContextValue {
  const ctx = useContext(UIContext)
  if (!ctx) throw new Error('useUI must be used within UIProvider')
  return ctx
}

export function useNavigate() {
  const { goBack } = useUI()
  return { goBack }
}
