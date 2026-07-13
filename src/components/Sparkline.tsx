import { useState, useEffect, useMemo, useRef } from 'react'
import { fetchChart } from '../lib/api'

interface SparklineProps {
  symbol: string
  sector: string
  change24h?: number | null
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

export default function Sparkline({ symbol, sector, change24h, width = 88, height = 36, className = '' }: SparklineProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [closes, setCloses] = useState<number[]>([])
  const [apiChange, setApiChange] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '120px 0px', threshold: 0.01 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    setLoading(true)
    fetchChart(symbol, sector, 30)
      .then(data => {
        if (cancelled) return
        setCloses(data.sparkline.length >= 2 ? data.sparkline : data.closes)
        setApiChange(data.change24h)
      })
      .catch(() => { if (!cancelled) setCloses([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [symbol, sector, visible])

  const change = change24h ?? apiChange

  const { path, isUp } = useMemo(() => {
    if (closes.length < 2) return { path: '', isUp: change !== null ? change >= 0 : true }
    const trendUp = change !== null ? change >= 0 : closes[closes.length - 1] >= closes[0]
    return {
      path: buildPath(closes, width, height),
      isUp: trendUp,
    }
  }, [closes, width, height, change])

  if (!visible || loading) {
    return (
      <div
        ref={rootRef}
        className={`bg-surface-raised rounded animate-pulse ${className}`}
        style={{ width, height }}
      />
    )
  }

  if (!path) {
    return <div ref={rootRef} className={className} style={{ width, height }} />
  }

  const stroke = isUp ? '#34D399' : '#FB7185'
  const fillId = `spark-${symbol}`

  return (
    <div ref={rootRef} className={className} style={{ width, height }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block w-full h-full">
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.25" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${path} L${width - 2},${height} L2,${height} Z`} fill={`url(#${fillId})`} />
        <path d={path} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}
