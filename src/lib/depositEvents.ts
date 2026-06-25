/** Fired when a new deposit notification is detected — portfolio pages refresh in response. */
export const DEPOSIT_REFRESH_EVENT = 'stonks:deposit'

/** Fired when bridge step 1 completes — portfolio polls for BSC arrival. */
export const BRIDGE_PROGRESS_EVENT = 'stonks:bridge-progress'

export function dispatchDepositRefresh() {
  window.dispatchEvent(new CustomEvent(DEPOSIT_REFRESH_EVENT))
}

export function dispatchBridgeProgressRefresh() {
  window.dispatchEvent(new CustomEvent(BRIDGE_PROGRESS_EVENT))
}
