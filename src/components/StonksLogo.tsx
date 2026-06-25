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
  const isLight = theme === 'light'
  const src = isLight ? LOGO.light : LOGO.dark

  if (variant === 'compact') {
    const icon = size === 'lg' ? 'h-12 w-12' : size === 'md' ? 'h-9 w-9' : 'h-8 w-8'
    const text = size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-lg' : 'text-base'
    const gap = size === 'lg' ? 'gap-2' : 'gap-2.5'
    const wordmark = isLight
      ? 'from-cyan-600 via-sky-600 to-violet-600'
      : 'from-[#22d3ee] via-[#38bdf8] to-[#a855f7]'
    return (
      <div className={`flex items-center ${gap} shrink-0 min-w-0 ${className}`}>
        <div
          className={`relative ${icon} shrink-0 overflow-hidden rounded-[10px] ring-1 ring-hairline ${
            isLight ? 'bg-white shadow-sm' : 'bg-surface-card'
          }`}
        >
          <img
            src={src}
            alt=""
            aria-hidden
            className="absolute left-0 top-0 h-[64%] w-full object-cover object-top select-none"
            draggable={false}
          />
        </div>
        <span
          className={`font-display font-bold ${text} tracking-tight lowercase whitespace-nowrap bg-gradient-to-r ${wordmark} bg-clip-text text-transparent`}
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
