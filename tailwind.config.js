/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // TypeUI Elegant semantic tokens
        primary: {
          DEFAULT: '#3B82F6',
          hover: '#2563EB',
          muted: '#EFF6FF',
        },
        secondary: {
          DEFAULT: '#8B5CF6',
          muted: '#F5F3FF',
        },
        bg: '#F8FAFC',
        surface: {
          DEFAULT: '#FFFFFF',
          card: '#FFFFFF',
          raised: '#F9FAFB',
          border: '#E5E7EB',
          hover: '#F3F4F6',
          muted: '#F1F5F9',
        },
        accent: {
          DEFAULT: '#3B82F6',
          hover: '#2563EB',
          muted: '#EFF6FF',
        },
        gain: {
          DEFAULT: '#16A34A',
          muted: '#F0FDF4',
          text: '#16A34A',
        },
        loss: {
          DEFAULT: '#DC2626',
          muted: '#FEF2F2',
          text: '#DC2626',
        },
        warning: {
          DEFAULT: '#D97706',
          muted: '#FFFBEB',
        },
        ink: {
          primary: '#111827',
          secondary: '#4B5563',
          muted: '#9CA3AF',
          dim: '#D1D5DB',
        },
        cyan: {
          DEFAULT: '#8B5CF6',
          muted: '#F5F3FF',
        },
      },
      fontFamily: {
        sans: ['"Google Sans Flex"', 'system-ui', 'sans-serif'],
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
        card: '0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(0,0,0,0.04)',
        'card-hover': '0 4px 24px rgba(0,0,0,0.08)',
        soft: '0 1px 3px rgba(0,0,0,0.06)',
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
      },
      keyframes: {
        flashGain: { '0%': { backgroundColor: '#F0FDF4' }, '100%': { backgroundColor: 'transparent' } },
        flashLoss: { '0%': { backgroundColor: '#FEF2F2' }, '100%': { backgroundColor: 'transparent' } },
        pulseDot: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.4 } },
        slideUp: { '0%': { transform: 'translateY(12px)', opacity: 0 }, '100%': { transform: 'translateY(0)', opacity: 1 } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-6px)' } },
        successPop: { '0%': { transform: 'scale(0.5)', opacity: 0 }, '100%': { transform: 'scale(1)', opacity: 1 } },
        successDraw: { to: { strokeDashoffset: 0 } },
      },
    },
  },
  plugins: [],
}
