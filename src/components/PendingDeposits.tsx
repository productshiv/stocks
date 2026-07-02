import { chainLabel } from '../lib/chains'
import { useAppConfig } from '../contexts/ConfigContext'
import type { DepositAction } from '../types'

interface PendingDepositsProps {
  actions: DepositAction[]
  onBridge: (action: DepositAction) => void
}

export default function PendingDeposits({ actions, onBridge }: PendingDepositsProps) {
  const { activeChain } = useAppConfig()
  if (actions.length === 0) return null

  const destLabels = [...new Set(
    actions.map(a => {
      const dest = a.destChain === 'base-mainnet'
        ? activeChain
        : (a.destChain ?? activeChain)
      return chainLabel(dest)
    }),
  )]
  const heading = destLabels.length === 1 ? `Bridge to ${destLabels[0]}` : 'Bridge deposits'

  return (
    <div className="card overflow-hidden border-primary/20">
      <div className="px-5 py-3 border-b border-hairline bg-primary-muted/30">
        <h2 className="text-ink-primary font-semibold text-sm">{heading}</h2>
        <p className="text-ink-muted text-xs mt-0.5">
          {actions.some(a => a.status === 'failed')
            ? 'Bridge didn\'t finish — your funds are still on the source chain'
            : 'Move cross-chain deposits in-app to start trading'}
        </p>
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
            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onBridge(action)}
                className="text-center text-xs font-semibold px-4 py-2 rounded-xl bg-neon-cyan text-[#04121A] shadow-glow hover:brightness-110 transition-all"
              >
                Bridge now
              </button>
              {action.bridgeUrl && action.sourceChain === 'solana-mainnet' && (
                <a
                  href={action.bridgeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-center text-xs font-medium px-4 py-2 rounded-xl border border-hairline text-ink-muted hover:text-ink-primary"
                >
                  External bridge ↗
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
