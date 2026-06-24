import { useTheme } from '../contexts/ThemeContext'
import { BRAND_NAME, LOGO } from '../lib/brand'

interface StonksLogoProps {
  className?: string
  height?: number
}

export default function StonksLogo({ className = '', height = 36 }: StonksLogoProps) {
  const { theme } = useTheme()
  const src = theme === 'light' ? LOGO.light : LOGO.dark

  return (
    <img
      src={src}
      alt={BRAND_NAME}
      height={height}
      className={`w-auto object-contain select-none ${className}`}
      draggable={false}
    />
  )
}
