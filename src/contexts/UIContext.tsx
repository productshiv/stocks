import { createContext, useContext, useState, type ReactNode } from 'react'

interface UIContextValue {
  search: string
  setSearch: (s: string) => void
}

const UIContext = createContext<UIContextValue | null>(null)

export function UIProvider({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState('')
  return <UIContext.Provider value={{ search, setSearch }}>{children}</UIContext.Provider>
}

export function useUI(): UIContextValue {
  const ctx = useContext(UIContext)
  if (!ctx) throw new Error('useUI must be used within UIProvider')
  return ctx
}
