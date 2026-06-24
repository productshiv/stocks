/** Fired when a new deposit notification is detected — portfolio pages refresh in response. */
export const DEPOSIT_REFRESH_EVENT = 'stonks:deposit'

export function dispatchDepositRefresh() {
  window.dispatchEvent(new CustomEvent(DEPOSIT_REFRESH_EVENT))
}
