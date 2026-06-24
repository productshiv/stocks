import AssetIcon from './AssetIcon'

/** Decorative glowing globe with floating ticker chips for the hero. */
export default function Globe() {
  return (
    <div className="relative w-[300px] h-[300px] sm:w-[360px] sm:h-[360px] select-none">
      {/* Outer glow */}
      <div className="absolute inset-0 rounded-full bg-primary/20 blur-[60px]" />

      {/* Sphere */}
      <div
        className="absolute inset-4 rounded-full overflow-hidden border border-primary/20"
        style={{
          background:
            'radial-gradient(circle at 35% 30%, rgba(34,211,238,0.35), rgba(99,102,241,0.18) 45%, rgba(6,7,15,0.0) 72%)',
          boxShadow: 'inset 0 0 60px rgba(34,211,238,0.25), inset -20px -20px 60px rgba(0,0,0,0.5)',
        }}
      >
        {/* Dotted landmasses */}
        <div
          className="absolute inset-0 text-primary"
          style={{
            backgroundImage: 'radial-gradient(currentColor 1px, transparent 1.6px)',
            backgroundSize: '11px 11px',
            opacity: 0.35,
            WebkitMaskImage: 'radial-gradient(circle at 50% 50%, #000 55%, transparent 72%)',
            maskImage: 'radial-gradient(circle at 50% 50%, #000 55%, transparent 72%)',
          }}
        />
        {/* Meridian / parallel lines */}
        <svg className="absolute inset-0 w-full h-full text-primary/30" viewBox="0 0 100 100" fill="none" preserveAspectRatio="none">
          <ellipse cx="50" cy="50" rx="48" ry="48" stroke="currentColor" strokeWidth="0.4" />
          <ellipse cx="50" cy="50" rx="22" ry="48" stroke="currentColor" strokeWidth="0.4" />
          <ellipse cx="50" cy="50" rx="40" ry="48" stroke="currentColor" strokeWidth="0.3" />
          <ellipse cx="50" cy="50" rx="48" ry="22" stroke="currentColor" strokeWidth="0.4" />
          <ellipse cx="50" cy="50" rx="48" ry="40" stroke="currentColor" strokeWidth="0.3" />
        </svg>
        {/* Rotating sheen */}
        <div
          className="absolute inset-0 animate-glow-pulse"
          style={{ background: 'conic-gradient(from 210deg, transparent, rgba(34,211,238,0.18), transparent 40%)' }}
        />
      </div>

      {/* Floating ticker chips */}
      <FloatChip symbol="TSLAx" className="left-[-6%] top-[42%]" delay="0s" />
      <FloatChip symbol="AAPLx" className="right-[2%] top-[10%]" delay="1.2s" />
      <FloatChip symbol="NVDAx" className="right-[-4%] bottom-[18%]" delay="2.1s" />
    </div>
  )
}

function FloatChip({ symbol, className, delay }: { symbol: string; className: string; delay: string }) {
  return (
    <div
      className={`absolute glass rounded-2xl p-2.5 animate-float shadow-glow ${className}`}
      style={{ animationDelay: delay }}
    >
      <AssetIcon symbol={symbol} size={36} />
    </div>
  )
}
