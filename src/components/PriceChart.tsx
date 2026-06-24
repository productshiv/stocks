import { useState, useEffect, useMemo } from 'react'
import { fetchChart } from '../lib/api'

interface PriceChartProps {
  symbol: string
  sector: string
  change24h?: number | null
  height?: number
}

function buildAreaPath(values: number[], width: number, height: number): { line: string; area: string } {
  if (values.length < 2) return { line: '', area: '' }
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const padX = 4
  const padY = 8

  const points = values.map((v, i) => {
    const x = padX + (i / (values.length - 1)) * (width - padX * 2)
    const y = padY + (1 - (v - min) / range) * (height - padY * 2)
    return { x, y }
  })

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const area = `${line} L${points[points.length - 1].x.toFixed(1)},${height} L${points[0].x.toFixed(1)},${height} Z`

  return { line, area }
}

export default function PriceChart({ symbol, sector, change24h, height = 140 }: PriceChartProps) {
  const [closes, setCloses] = useState<number[]>([])
  const [apiChange, setApiChange] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const width = 400

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchChart(symbol, sector, 50)
      .then(data => {
        if (!cancelled) {
          setCloses(data.closes)
          setApiChange(data.change24h)
        }
      })
      .catch(() => { if (!cancelled) setCloses([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [symbol, sector])

  const change = change24h ?? apiChange

  const { line, area, isUp, periodChangePct } = useMemo(() => {
    if (closes.length < 2) {
      return { line: '', area: '', isUp: change !== null ? change >= 0 : true, periodChangePct: change ?? 0 }
    }
    const first = closes[0]
    const last = closes[closes.length - 1]
    const { line, area } = buildAreaPath(closes, width, height)
    return {
      line,
      area,
      isUp: change !== null ? change >= 0 : last >= first,
      periodChangePct: change ?? (first ? ((last - first) / first) * 100 : 0),
    }
  }, [closes, height, change])

  if (loading) {
    return <div className="w-full bg-surface-raised rounded-xl animate-pulse" style={{ height }} />
  }

  if (!line) {
    return (
      <div className="w-full flex items-center justify-center text-ink-muted text-caption rounded-xl bg-surface-muted border border-surface-border" style={{ height }}>
        Chart unavailable
      </div>
    )
  }

  const stroke = isUp ? '#16A34A' : '#DC2626'
  const gradId = `chart-${symbol}`

  return (
    <div className="bg-surface-muted border border-surface-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="text-ink-muted text-xs">30-day chart</span>
        <span className={`text-xs font-mono font-semibold ${isUp ? 'text-gain' : 'text-loss'}`}>
          {isUp ? '▲' : '▼'} {Math.abs(periodChangePct).toFixed(2)}% <span className="text-ink-muted font-normal">24h</span>
        </span>
      </div>
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.3" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gradId})`} />
        <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}
