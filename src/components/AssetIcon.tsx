import { useState, useEffect } from 'react'
import { getAssetLogo } from '../lib/logos'

interface AssetIconProps {
  symbol: string
  size?: number
  className?: string
  fallbackColor?: string
}

export default function AssetIcon({ symbol, size = 36, className = '', fallbackColor }: AssetIconProps) {
  const [srcIndex, setSrcIndex] = useState(0)
  const [failed, setFailed] = useState(false)

  const primary = getAssetLogo(symbol)
  const sources = primary
    ? [primary]
    : []

  const color = fallbackColor ?? '#3b82f6'
  const currentSrc = sources[srcIndex]

  useEffect(() => {
    setSrcIndex(0)
    setFailed(false)
  }, [symbol])

  if (!currentSrc || failed) {
    return (
      <div
        className={`rounded-full flex items-center justify-center font-bold flex-shrink-0 ${className}`}
        style={{
          width: size,
          height: size,
          backgroundColor: `${color}22`,
          border: `1px solid ${color}44`,
          color,
          fontSize: size * 0.32,
        }}
      >
        {symbol.replace(/x$/, '').slice(0, 2)}
      </div>
    )
  }

  return (
    <img
      src={currentSrc}
      alt={symbol}
      width={size}
      height={size}
      className={`rounded-full object-cover flex-shrink-0 bg-white/5 ${className}`}
      onError={() => {
        if (srcIndex < sources.length - 1) {
          setSrcIndex(i => i + 1)
        } else {
          setFailed(true)
        }
      }}
    />
  )
}
