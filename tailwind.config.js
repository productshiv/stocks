/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // ── Futuristic dark theme — neon cyan × violet on deep space navy ──
        primary: {
          DEFAULT: '#22D3EE',
          hover: '#06B6D4',
          muted: 'rgba(34,211,238,0.10)',
        },
        secondary: {
          DEFAULT: '#A855F7',
          muted: 'rgba(168,85,247,0.10)',
        },
        bg: '#06070F',
        surface: {
          DEFAULT: '#0C1020',
          card: '#0E1326',
          raised: '#141A30',
          border: '#212A45',
          hover: '#18203A',
          muted: '#10162A',
        },
        accent: {
          DEFAULT: '#22D3EE',
          hover: '#06B6D4',
          muted: 'rgba(34,211,238,0.10)',
        },
        gain: {
          DEFAULT: '#34D399',
          muted: 'rgba(52,211,153,0.12)',
          text: '#34D399',
        },
        loss: {
          DEFAULT: '#FB7185',
          muted: 'rgba(251,113,133,0.12)',
          text: '#FB7185',
        },
        warning: {
          DEFAULT: '#FBBF24',
          muted: 'rgba(251,191,36,0.12)',
        },
        ink: {
          primary: '#F8FAFC',
          secondary: '#9FB0CC',
          muted: '#64748B',
          dim: '#3A4466',
        },
        cyan: {
          DEFAULT: '#A855F7',
          muted: 'rgba(168,85,247,0.10)',
        },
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
        card: '0 1px 2px rgba(0,0,0,0.4), 0 8px 32px rgba(0,0,0,0.35)',
        'card-hover': '0 8px 40px rgba(0,0,0,0.5)',
        soft: '0 1px 3px rgba(0,0,0,0.4)',
        glow: '0 0 0 1px rgba(34,211,238,0.25), 0 0 28px rgba(34,211,238,0.18)',
        'glow-violet': '0 0 0 1px rgba(168,85,247,0.25), 0 0 28px rgba(168,85,247,0.18)',
        'glow-gain': '0 0 24px rgba(52,211,153,0.25)',
        'glow-loss': '0 0 24px rgba(251,113,133,0.25)',
      },
      backgroundImage: {
        'grid-faint':
          'linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)',
        'neon-cyan': 'linear-gradient(135deg, #22D3EE 0%, #0EA5E9 100%)',
        'neon-violet': 'linear-gradient(135deg, #A855F7 0%, #6366F1 100%)',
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
        flashGain: { '0%': { backgroundColor: 'rgba(52,211,153,0.18)' }, '100%': { backgroundColor: 'transparent' } },
        flashLoss: { '0%': { backgroundColor: 'rgba(251,113,133,0.18)' }, '100%': { backgroundColor: 'transparent' } },
        pulseDot: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.4 } },
        slideUp: { '0%': { transform: 'translateY(12px)', opacity: 0 }, '100%': { transform: 'translateY(0)', opacity: 1 } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-6px)' } },
        successPop: { '0%': { transform: 'scale(0.5)', opacity: 0 }, '100%': { transform: 'scale(1)', opacity: 1 } },
        successDraw: { to: { strokeDashoffset: 0 } },
        glowPulse: {
          '0%,100%': { opacity: 0.6 },
          '50%': { opacity: 1 },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
    },
  },
  plugins: [],
}
