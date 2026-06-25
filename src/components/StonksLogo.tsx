import { useTheme } from '../contexts/ThemeContext'
import { BRAND_NAME, LOGO } from '../lib/brand'

interface StonksLogoProps {
  className?: string
  /** full = stacked image; compact = icon + wordmark for nav bars */
  variant?: 'full' | 'compact'
  size?: 'sm' | 'md' | 'lg'
}

export default function StonksLogo({ className = '', variant = 'full', size = 'sm' }: StonksLogoProps) {
  const { theme } = useTheme()
  const src = theme === 'light' ? LOGO.light : LOGO.dark

  if (variant === 'compact') {
    const icon = size === 'lg' ? 'h-12 w-12' : size === 'md' ? 'h-9 w-9' : 'h-8 w-8'
    const text = size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-lg' : 'text-base'
    const gap = size === 'lg' ? 'gap-2' : 'gap-2.5'
    return (
      <div className={`flex items-center ${gap} shrink-0 min-w-0 ${className}`}>
        <div className={`relative ${icon} shrink-0 overflow-hidden rounded-[10px] ring-1 ring-hairline`}>
          <img
            src={src}
            alt=""
            aria-hidden
            className="absolute left-0 top-0 h-[155%] w-full object-cover object-[50%_0%] select-none"
            draggable={false}
          />
        </div>
        <span
          className={`font-display font-bold ${text} tracking-tight lowercase whitespace-nowrap bg-gradient-to-r from-[#22d3ee] via-[#38bdf8] to-[#a855f7] bg-clip-text text-transparent`}
        >
          stonks
        </span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={BRAND_NAME}
      className={`w-[140px] h-auto object-contain object-left select-none ${className}`}
      draggable={false}
    />
  )
}
