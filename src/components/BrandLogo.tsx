// Cropsfire (CFI) logo — an inline SVG so it's crisp at any size and theme-aware.
// The mark is a rounded badge with a crops→fire gradient and a white flame glyph;
// the wordmark uses the current text color so it inverts cleanly in dark mode.
import { BRAND_NAME, BRAND_COLORS } from '../lib/brand'

interface BrandLogoProps {
  className?: string
  /** full = mark + wordmark; compact = mark only */
  variant?: 'full' | 'compact'
  size?: 'sm' | 'md' | 'lg'
}

const MARK_PX = { sm: 28, md: 32, lg: 36 } as const
const TEXT_CLS = { sm: 'text-lg', md: 'text-xl', lg: 'text-[1.6rem]' } as const

function Mark({ px }: { px: number }) {
  const id = 'cfi-grad'
  return (
    <svg width={px} height={px} viewBox="0 0 32 32" fill="none" className="shrink-0" aria-hidden>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path
        d="M16 6c2.6 3.1 4.2 5.1 4.2 8.2a4.2 4.2 0 0 1-8.4 0c0-1.6.8-2.9 2.1-3.9-.1 1 .4 2 1.2 2.5-.6-2.4.2-5 2.1-7.1z"
        fill="#fff"
      />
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
