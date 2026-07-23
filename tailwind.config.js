/** @type {import('tailwindcss').Config} */

// Semantic color backed by a CSS variable holding "R G B" channels, so Tailwind
// opacity modifiers (e.g. bg-primary/10) keep working across themes.
const ch = (name) => `rgb(var(${name}) / <alpha-value>)`

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: ch('--c-primary'),
          hover: ch('--c-primary-hover'),
          muted: 'rgb(var(--c-primary) / 0.12)',
          foreground: ch('--c-on-primary'),
        },
        secondary: {
          DEFAULT: ch('--c-secondary'),
          muted: 'rgb(var(--c-secondary) / 0.12)',
        },
        bg: ch('--c-bg'),
        surface: {
          DEFAULT: ch('--c-surface'),
          card: ch('--c-surface-card'),
          raised: ch('--c-surface-raised'),
          border: ch('--c-surface-border'),
          hover: ch('--c-surface-hover'),
          muted: ch('--c-surface-muted'),
        },
        accent: {
          DEFAULT: ch('--c-primary'),
          hover: ch('--c-primary-hover'),
          muted: 'rgb(var(--c-primary) / 0.12)',
        },
        gain: {
          DEFAULT: ch('--c-gain'),
          muted: 'rgb(var(--c-gain) / 0.12)',
          text: ch('--c-gain'),
        },
        loss: {
          DEFAULT: ch('--c-loss'),
          muted: 'rgb(var(--c-loss) / 0.12)',
          text: ch('--c-loss'),
        },
        warning: {
          DEFAULT: ch('--c-warning'),
          muted: 'rgb(var(--c-warning) / 0.12)',
        },
        ink: {
          primary: ch('--c-ink-primary'),
          secondary: ch('--c-ink-secondary'),
          muted: ch('--c-ink-muted'),
          dim: ch('--c-ink-dim'),
        },
        cyan: {
          DEFAULT: ch('--c-secondary'),
          muted: 'rgb(var(--c-secondary) / 0.12)',
        },
        // Theme-aware translucent helpers (flip between light/dark)
        hairline: 'var(--hairline)',
        'hairline-strong': 'var(--hairline-strong)',
        panel: 'var(--panel)',
        'panel-2': 'var(--panel-2)',
        sheen: 'var(--sheen)',
      },
      fontFamily: {
        sans: ['"Google Sans Flex"', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', '"Google Sans Flex"', 'system-ui', 'sans-serif'],
        mono: ['"Anonymous Pro"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        caption: ['14px', { lineHeight: '1.5' }],
        body: ['16px', { lineHeight: '1.6' }],
        lead: ['18px', { lineHeight: '1.6' }],
        h3: ['24px', { lineHeight: '1.3', fontWeight: '600' }],
        h2: ['32px', { lineHeight: '1.2', fontWeight: '600' }],
        h1: ['40px', { lineHeight: '1.15', fontWeight: '600' }],
      },
      borderRadius: {
        elegant: '12px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(0,0,0,0.35), 0 6px 20px rgba(0,0,0,0.28)',
        'card-hover': '0 6px 28px rgba(0,0,0,0.4)',
        soft: '0 1px 3px rgba(0,0,0,0.35)',
        glow: '0 0 0 1px rgba(45,212,191,0.14), 0 4px 16px rgba(0,0,0,0.18)',
        'glow-violet': '0 0 0 1px rgba(129,140,248,0.14), 0 4px 16px rgba(0,0,0,0.18)',
        'glow-gain': '0 2px 12px rgba(52,168,110,0.14)',
        'glow-loss': '0 2px 12px rgba(220,72,72,0.14)',
      },
      backgroundImage: {
        'grid-faint':
          'linear-gradient(rgba(255,255,255,0.016) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.016) 1px, transparent 1px)',
        'neon-cyan': 'linear-gradient(135deg, #2DD4BF 0%, #0F766E 100%)',
        'neon-violet': 'linear-gradient(135deg, #818CF8 0%, #4F46E5 100%)',
      },
      animation: {
        'flash-gain': 'flashGain 0.7s ease-out',
        'flash-loss': 'flashLoss 0.7s ease-out',
        'pulse-dot': 'pulseDot 2s ease-in-out infinite',
        'slide-up': 'slideUp 0.25s cubic-bezier(0.16,1,0.3,1)',
        'fade-in': 'fadeIn 0.2s ease-out',
        float: 'float 6s ease-in-out infinite',
        'success-pop': 'successPop 0.5s cubic-bezier(0.34,1.56,0.64,1) forwards',
        'success-draw': 'successDraw 0.6s ease-out 0.3s forwards',
        'glow-pulse': 'glowPulse 3s ease-in-out infinite',
        shimmer: 'shimmer 2.5s linear infinite',
      },
      keyframes: {
        flashGain: { '0%': { backgroundColor: 'rgba(52,168,110,0.14)' }, '100%': { backgroundColor: 'transparent' } },
        flashLoss: { '0%': { backgroundColor: 'rgba(220,72,72,0.14)' }, '100%': { backgroundColor: 'transparent' } },
        pulseDot: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.4 } },
        slideUp: { '0%': { transform: 'translateY(12px)', opacity: 0 }, '100%': { transform: 'translateY(0)', opacity: 1 } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-6px)' } },
        successPop: { '0%': { transform: 'scale(0.5)', opacity: 0 }, '100%': { transform: 'scale(1)', opacity: 1 } },
        successDraw: { to: { strokeDashoffset: 0 } },
        glowPulse: { '0%,100%': { opacity: 0.6 }, '50%': { opacity: 1 } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
      },
    },
  },
  plugins: [],
}
