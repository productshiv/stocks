import { useTheme } from '../contexts/ThemeContext'
import { BRAND_NAME, LOGO } from '../lib/brand'

interface StonksLogoProps {
  className?: string
  /** full = mark + name; compact = mark only */
  variant?: 'full' | 'compact'
  size?: 'sm' | 'md' | 'lg'
}

const FULL_HEIGHT = {
  sm: 'h-8',
  md: 'h-9',
  lg: 'h-10',
} as const

const MARK_SIZE = {
  sm: 'h-8 w-8',
  md: 'h-9 w-9',
  lg: 'h-10 w-10',
} as const

export default function StonksLogo({ className = '', variant = 'full', size = 'sm' }: StonksLogoProps) {
  const { theme } = useTheme()

  if (variant === 'compact') {
    return (
      <img
        src={LOGO.mark}
        alt={BRAND_NAME}
        className={`${MARK_SIZE[size]} shrink-0 object-contain select-none ${className}`}
        draggable={false}
      />
    )
  }

  // Dark UI → white wordmark; light UI → navy wordmark
  const src = theme === 'light' ? LOGO.full : LOGO.fullLight

  return (
    <img
      src={src}
      alt={BRAND_NAME}
      className={`${FULL_HEIGHT[size]} w-auto max-w-[160px] object-contain object-left select-none ${className}`}
      draggable={false}
    />
  )
}
