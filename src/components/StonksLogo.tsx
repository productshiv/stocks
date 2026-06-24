import { useTheme } from '../contexts/ThemeContext'
import { BRAND_NAME, LOGO } from '../lib/brand'

interface StonksLogoProps {
  className?: string
  /** full = stacked image for sidebar; compact = icon + wordmark for headers */
  variant?: 'full' | 'compact'
  /** Bump compact size on marketing pages */
  size?: 'sm' | 'md'
}

export default function StonksLogo({ className = '', variant = 'full', size = 'sm' }: StonksLogoProps) {
  const { theme } = useTheme()
  const src = theme === 'light' ? LOGO.light : LOGO.dark

  if (variant === 'compact') {
    const icon = size === 'md' ? 'h-10 w-10' : 'h-8 w-8'
    const text = size === 'md' ? 'text-xl' : 'text-[15px]'
    return (
      <div className={`flex items-center gap-2.5 shrink-0 ${className}`}>
        <div className={`relative ${icon} shrink-0 overflow-hidden rounded-xl`}>
          <img
            src={src}
            alt=""
            aria-hidden
            className="absolute left-0 top-0 h-[170%] w-full object-cover object-top select-none"
            draggable={false}
          />
        </div>
        <span className={`font-display font-bold ${text} tracking-tight text-ink-primary lowercase whitespace-nowrap`}>
          stonks
        </span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={BRAND_NAME}
      className={`h-12 w-auto max-w-[160px] object-contain object-left select-none ${className}`}
      draggable={false}
    />
  )
}
