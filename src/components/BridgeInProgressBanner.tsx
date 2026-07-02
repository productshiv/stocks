import { chainLabel, explorerTxUrl } from '../lib/chains'
import { useAppConfig } from '../contexts/ConfigContext'
import { CHAIN_LOGOS } from '../lib/logos'
import type { BridgeProgressItem } from '../hooks/useBridgeProgress'

interface BridgeInProgressBannerProps {
  items: BridgeProgressItem[]
  destUsdcBalance?: number | null
}

export default function BridgeInProgressBanner({ items, destUsdcBalance }: BridgeInProgressBannerProps) {
  const { activeChain } = useAppConfig()
  if (items.length === 0) return null

  return (
    <div className="card overflow-hidden border-primary/30 shadow-glow">
      <div className="px-5 py-3 border-b border-hairline bg-primary-muted/40 flex items-center gap-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-60" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary" />
        </span>
        <div>
          <h2 className="text-ink-primary font-semibold text-sm">Bridge in progress</h2>
          <p className="text-ink-muted text-xs">We check every 5 seconds — we&apos;ll update when funds arrive</p>
        </div>
      </div>
      <div className="divide-y divide-surface-border">
        {items.map(item => (
          <div key={item.id} className="px-5 py-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-ink-primary text-sm font-medium">
                  ~{item.amount} {item.symbol} → USDC on {chainLabel(item.destChain ?? activeChain)}
                </p>
                <p className="text-ink-muted text-xs mt-1 flex items-center gap-1.5">
                  {CHAIN_LOGOS[item.sourceChain] && (
                    <img src={CHAIN_LOGOS[item.sourceChain]} alt="" className="w-3.5 h-3.5 rounded-full" />
                  )}
                  Signed on {chainLabel(item.sourceChain)} · moving to your trading account soon
                </p>
                <p className="text-ink-secondary text-xs mt-2 leading-relaxed">
                  {item.message}
                </p>
              </div>
              {item.sourceTxHash && (
                <a
                  href={explorerTxUrl(item.sourceChain, item.sourceTxHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-accent hover:underline shrink-0"
                >
                  View on {chainLabel(item.sourceChain)} ↗
                </a>
              )}
            </div>
            <div className="h-1.5 rounded-full bg-surface-raised overflow-hidden">
              <div className="h-full w-1/3 bg-primary rounded-full animate-pulse" />
            </div>
          </div>
        ))}
      </div>
      {destUsdcBalance != null && destUsdcBalance > 0 && (
        <div className="px-5 py-2 border-t border-hairline bg-surface-raised/30 text-ink-muted text-[11px]">
          Destination USDC detected: {destUsdcBalance.toFixed(4)} — waiting for full bridge amount…
        </div>
      )}
    </div>
  )
}
