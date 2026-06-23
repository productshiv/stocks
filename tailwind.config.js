/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#04091a',
        surface: {
          DEFAULT: '#07112a',
          card:    '#0b1a35',
          raised:  '#0e2040',
          border:  '#17305a',
          hover:   '#112649',
        },
        accent: {
          DEFAULT: '#3b82f6',
          hover:   '#2d70e0',
          muted:   '#0f2a5c',
          glow:    'rgba(59,130,246,0.15)',
        },
        cyan: {
          DEFAULT: '#00c8ff',
          muted:   '#001e2e',
        },
        gain: {
          DEFAULT: '#00e599',
          muted:   '#002e1f',
          text:    '#00e599',
        },
        loss: {
          DEFAULT: '#ff3b5c',
          muted:   '#2d0515',
          text:    '#ff3b5c',
        },
        ink: {
          primary:   '#e8f0fe',
          secondary: '#7896c4',
          muted:     '#3a5580',
          dim:       '#162340',
        },
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'Consolas', 'monospace'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      backgroundImage: {
        'navy-glow':   'radial-gradient(ellipse at 50% 0%, rgba(59,130,246,0.12) 0%, transparent 70%)',
        'card-shine':  'linear-gradient(135deg, rgba(255,255,255,0.03) 0%, transparent 60%)',
        'hero-grid':   'linear-gradient(rgba(23,48,90,0.4) 1px, transparent 1px), linear-gradient(90deg, rgba(23,48,90,0.4) 1px, transparent 1px)',
      },
  animation: {
    'flash-gain':   'flashGain 0.7s ease-out',
    'flash-loss':   'flashLoss 0.7s ease-out',
    'pulse-dot':    'pulseDot 2s ease-in-out infinite',
    'slide-up':     'slideUp 0.25s cubic-bezier(0.16,1,0.3,1)',
    'fade-in':      'fadeIn 0.2s ease-out',
    'glow-pulse':   'glowPulse 3s ease-in-out infinite',
    'float':        'float 6s ease-in-out infinite',
    'success-pop':  'successPop 0.5s cubic-bezier(0.34,1.56,0.64,1) forwards',
    'success-draw': 'successDraw 0.6s ease-out 0.3s forwards',
  },
  keyframes: {
    flashGain:  { '0%': { backgroundColor: '#002e1f' }, '100%': { backgroundColor: 'transparent' } },
    flashLoss:  { '0%': { backgroundColor: '#2d0515' }, '100%': { backgroundColor: 'transparent' } },
    pulseDot:   { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.3 } },
    slideUp:    { '0%': { transform: 'translateY(12px)', opacity: 0 }, '100%': { transform: 'translateY(0)', opacity: 1 } },
    fadeIn:     { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
    glowPulse:  { '0%,100%': { boxShadow: '0 0 20px rgba(59,130,246,0.15)' }, '50%': { boxShadow: '0 0 40px rgba(59,130,246,0.3)' } },
    float:      { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
    successPop: { '0%': { transform: 'scale(0.5)', opacity: 0 }, '100%': { transform: 'scale(1)', opacity: 1 } },
    successDraw:{ 'to': { strokeDashoffset: 0 } },
  },
      boxShadow: {
        'card':   '0 1px 3px rgba(0,0,0,0.4), 0 0 0 1px rgba(23,48,90,0.8)',
        'glow-sm': '0 0 20px rgba(59,130,246,0.2)',
        'glow-md': '0 0 40px rgba(59,130,246,0.25)',
      },
    },
  },
  plugins: [],
}
