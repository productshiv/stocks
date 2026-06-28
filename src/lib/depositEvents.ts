/** Fired when a new deposit notification is detected — portfolio pages refresh in response. */
export const DEPOSIT_REFRESH_EVENT = 'stonks:deposit'

/** Fired when bridge step 1 completes — portfolio polls for BSC arrival. */
export const BRIDGE_PROGRESS_EVENT = 'stonks:bridge-progress'

export function dispatchDepositRefresh() {
  window.dispatchEvent(new CustomEvent(DEPOSIT_REFRESH_EVENT))
}

/** Re-fetch portfolio after trades — Tatum/RPC can lag a few seconds. */
export function schedulePortfolioRefresh() {
  dispatchDepositRefresh()
  for (const delayMs of [3_000, 15_000, 45_000]) {
    window.setTimeout(() => dispatchDepositRefresh(), delayMs)
  }
}

export function dispatchBridgeProgressRefresh() {
  window.dispatchEvent(new CustomEvent(BRIDGE_PROGRESS_EVENT))
}
