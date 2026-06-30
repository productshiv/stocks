/** Shown when AA wallet funds on BSC cannot be moved (Tatum bundler off; Pimlico can't guess factory). */
export const BSC_AA_WITHDRAW_BLOCKED =
  'Your BNB Chain balance is on a gasless smart-wallet address. Tatum\'s Portal signer has no BSC bundler '
  + '(Alchemy URL not found), and third-party bundlers like Pimlico cannot deploy the correct wallet type for Tatum\'s factory. '
  + 'Ask Tatum support to enable account-abstraction signing on eip155:56 for your app, or move funds via Ethereum where gasless signing works.'

export function isPortalBundlerError(message: string): boolean {
  return message.includes('Alchemy URL not found')
    || message.includes('TX_BUILD_FAILED')
    || message.includes('Failed to create user operation')
}
