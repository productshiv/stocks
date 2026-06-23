import { useState, useEffect, useMemo } from 'react'
import { fetchChart } from '../lib/api'

interface SparklineProps {
  symbol: string
  sector: string
  width?: number
  height?: number
  className?: string
}

function buildPath(values: number[], width: number, height: number): string {
  if (values.length < 2) return ''
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const pad = 2

  return values
    .map((v, i) => {
      const x = pad + (i / (values.length - 1)) * (width - pad * 2)
      const y = pad + (1 - (v - min) / range) * (height - pad * 2)
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

export default function Sparkline({ symbol, sector, width = 88, height = 36, className = '' }: SparklineProps) {
  const [closes, setCloses] = useState<number[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchChart(symbol, sector, 30)
      .then(data => { if (!cancelled) setCloses(data.closes) })
      .catch(() => { if (!cancelled) setCloses([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [symbol, sector])

  const { path, isUp } = useMemo(() => {
    if (closes.length < 2) return { path: '', isUp: true }
    return {
      path: buildPath(closes, width, height),
      isUp: closes[closes.length - 1] >= closes[0],
    }
  }, [closes, width, height])

  if (loading) {
    return (
      <div
        className={`bg-surface-raised rounded animate-pulse ${className}`}
        style={{ width, height }}
      />
    )
  }

  if (!path) {
    return <div className={className} style={{ width, height }} />
  }

  const stroke = isUp ? '#00e599' : '#ff3b5c'
  const fillId = `spark-${symbol}`

  return (
    <svg width={width} height={height} className={className} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.25" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L${width - 2},${height} L2,${height} Z`} fill={`url(#${fillId})`} />
      <path d={path} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
