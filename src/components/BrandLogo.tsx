// Cropsfi (CFI) logo — an inline SVG so it's crisp at any size and theme-aware.
// The mark is a rounded badge with a crops→fire gradient and a white flame glyph;
// the wordmark uses the current text color so it inverts cleanly in dark mode.
import { BRAND_NAME, BRAND_COLORS } from '../lib/brand'

interface BrandLogoProps {
  className?: string
  /** full = mark + wordmark; compact = mark only */
  variant?: 'full' | 'compact'
  size?: 'sm' | 'md' | 'lg'
}

const MARK_PX = { sm: 22, md: 26, lg: 30 } as const
const TEXT_CLS = { sm: 'text-base', md: 'text-lg', lg: 'text-xl' } as const

// A clean uptrend arrow (growth) on a crops→finance gradient badge.
function Mark({ px }: { px: number }) {
  const id = 'cfi-grad'
  return (
    <svg width={px} height={px} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill={`url(#${id})`} />
      <path
        d="M8 20.5 13.5 15l3.5 3.5L24 11"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M19.5 11H24v4.5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor={BRAND_COLORS.cropFrom} />
          <stop offset="1" stopColor={BRAND_COLORS.fireTo} />
        </linearGradient>
      </defs>
    </svg>
  )
}

export default function BrandLogo({ className = '', variant = 'full', size = 'sm' }: BrandLogoProps) {
  const px = MARK_PX[size]
  if (variant === 'compact') {
    return <span className={`inline-flex select-none ${className}`}><Mark px={px} /></span>
  }
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <Mark px={px} />
      <span className={`font-display font-bold tracking-tight text-ink-primary ${TEXT_CLS[size]}`}>
        {BRAND_NAME}
      </span>
    </span>
  )
}
