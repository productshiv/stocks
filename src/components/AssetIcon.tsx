import { useState } from 'react'
import { getAssetLogo } from '../lib/logos'

interface AssetIconProps {
  symbol: string
  size?: number
  className?: string
  fallbackColor?: string
}

export default function AssetIcon({ symbol, size = 36, className = '', fallbackColor }: AssetIconProps) {
  const [failed, setFailed] = useState(false)
  const logo = getAssetLogo(symbol)
  const color = fallbackColor ?? '#3b82f6'

  if (!logo || failed) {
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
        {symbol.slice(0, 2)}
      </div>
    )
  }

  return (
    <img
      src={logo}
      alt={symbol}
      width={size}
      height={size}
      className={`rounded-full object-cover flex-shrink-0 bg-surface-raised ${className}`}
      onError={() => setFailed(true)}
    />
  )
}
