import { chainLabel } from '../lib/chains'
import type { DepositAction } from '../types'

interface PendingDepositsProps {
  actions: DepositAction[]
}

export default function PendingDeposits({ actions }: PendingDepositsProps) {
  if (actions.length === 0) return null

  return (
    <div className="card overflow-hidden border-primary/20">
      <div className="px-5 py-3 border-b border-hairline bg-primary-muted/30">
        <h2 className="text-ink-primary font-semibold text-sm">Pending cross-chain moves</h2>
        <p className="text-ink-muted text-xs mt-0.5">Bridge to BNB Chain to trade xStocks</p>
      </div>
      <div className="divide-y divide-surface-border">
        {actions.map(action => (
          <div key={action.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-ink-primary text-sm font-medium">
                {action.amount} {action.symbol}
                <span className="text-ink-muted font-normal"> on {chainLabel(action.sourceChain)}</span>
              </p>
              <p className="text-ink-muted text-xs mt-0.5">{action.message}</p>
            </div>
            {action.bridgeUrl && (
              <a
                href={action.bridgeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-center text-xs font-semibold px-4 py-2 rounded-xl bg-neon-cyan text-[#04121A] shadow-glow hover:brightness-110 transition-all"
              >
                Bridge to BNB Chain ↗
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
