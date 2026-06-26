import {
  predictLightAccountAddress,
  predictMultiOwnerLightAccountAddress,
  predictModularAccountV2Address,
  toLightAccount,
  toModularAccountV2,
  toMultiOwnerLightAccount,
  AccountVersionRegistry,
  DefaultAddress,
  type LightAccountVersion,
} from '@alchemy/smart-accounts'
import {
  createPublicClient,
  encodeFunctionData,
  http,
  type Address,
  type Hex,
} from 'viem'
import { createBundlerClient } from 'viem/account-abstraction'
import { privateKeyToAccount } from 'viem/accounts'
import { bsc } from 'viem/chains'

const BSC_USDC = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d' as const

const erc20Abi = [
  {
    name: 'balanceOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
  {
    name: 'transfer',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }],
    outputs: [{ type: 'bool' }],
  },
] as const

export type DetectedAaAccount =
  | { kind: 'light'; version: LightAccountVersion<'LightAccount'>; salt: bigint }
  | { kind: 'multi-owner-light'; salt: bigint }
  | { kind: 'modular-v2-sma'; salt: bigint }

function eqAddr(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** Brute-force common Alchemy smart-account layouts until one matches the app wallet address. */
export function detectSmartAccount(
  ownerAddress: Address,
  smartWalletAddress: Address,
): DetectedAaAccount | null {
  const lightVersions = Object.keys(AccountVersionRegistry.LightAccount) as LightAccountVersion<'LightAccount'>[]
  for (const version of lightVersions) {
    for (let salt = 0n; salt <= 32n; salt++) {
      const predicted = predictLightAccountAddress({ version, salt, ownerAddress })
      if (eqAddr(predicted, smartWalletAddress)) {
        return { kind: 'light', version, salt }
      }
    }
  }

  for (let salt = 0n; salt <= 32n; salt++) {
    const predicted = predictMultiOwnerLightAccountAddress({ salt, ownerAddresses: [ownerAddress] })
    if (eqAddr(predicted, smartWalletAddress)) {
      return { kind: 'multi-owner-light', salt }
    }
  }

  for (let salt = 0n; salt <= 32n; salt++) {
    const predicted = predictModularAccountV2Address({
      factoryAddress: DefaultAddress.MAV2_FACTORY,
      implementationAddress: DefaultAddress.SMAV2_BYTECODE,
      salt,
      type: 'SMA',
      ownerAddress,
    })
    if (eqAddr(predicted, smartWalletAddress)) {
      return { kind: 'modular-v2-sma', salt }
    }
  }

  return null
}

function pimlicoBundlerUrl(apiKey: string): string {
  return `https://api.pimlico.io/v2/56/rpc?apikey=${encodeURIComponent(apiKey)}`
}

function bscPublicClient() {
  return createPublicClient({
    chain: bsc,
    transport: http('https://bsc-dataseed.binance.org'),
  })
}

function pimlicoApiKey(): string {
  const key = import.meta.env.VITE_PIMLICO_API_KEY as string | undefined
  if (!key?.trim()) {
    throw new Error(
      'BSC rescue bundler is not configured (missing VITE_PIMLICO_API_KEY). '
      + 'Add a Pimlico API key to your deploy env, redeploy, and retry.',
    )
  }
  return key.trim()
}

async function readUsdcBalance(client: ReturnType<typeof bscPublicClient>, holder: Address): Promise<bigint> {
  return client.readContract({
    address: BSC_USDC,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [holder],
  })
}

async function readBnbBalance(client: ReturnType<typeof bscPublicClient>, holder: Address): Promise<bigint> {
  return client.getBalance({ address: holder })
}

export interface RescueUsdcOpts {
  evmPrivateKey: Hex
  smartWalletAddress: Address
  recipientAddress: Address
  onProgress?: (message: string) => void
}

export interface RescueUsdcResult {
  userOperationHash: Hex
  amountRaw: bigint
  recipientAddress: Address
}

export async function rescueUsdcFromSmartWallet(opts: RescueUsdcOpts): Promise<RescueUsdcResult> {
  const owner = privateKeyToAccount(opts.evmPrivateKey)
  const ownerAddress = owner.address

  if (!eqAddr(ownerAddress, opts.recipientAddress)) {
    // Recipient can differ (e.g. another wallet) — only smart-wallet match is required.
  }

  opts.onProgress?.('Detecting smart-wallet type…')
  const detected = detectSmartAccount(ownerAddress, opts.smartWalletAddress)
  if (!detected) {
    throw new Error(
      'Could not match your app wallet to a known smart-account type. '
      + 'Contact support with your owner and smart-wallet addresses.',
    )
  }

  const publicClient = bscPublicClient()
  const apiKey = pimlicoApiKey()

  const usdcRaw = await readUsdcBalance(publicClient, opts.smartWalletAddress)
  if (usdcRaw <= 0n) {
    throw new Error('No USDC left on your BNB Chain smart wallet.')
  }

  const bnbWei = await readBnbBalance(publicClient, opts.smartWalletAddress)
  if (bnbWei < 10_000_000_000_000n) {
    const have = Number(bnbWei) / 1e18
    throw new Error(
      `Not enough BNB for gas on your smart wallet (have ${have.toFixed(6)} BNB). `
      + 'Send ~0.00005 BNB to your app address on BNB Chain, then retry.',
    )
  }

  opts.onProgress?.('Building account-abstraction transfer…')

  const account = await (async () => {
    switch (detected.kind) {
      case 'light':
        return toLightAccount({
          client: publicClient,
          owner,
          version: detected.version,
          salt: detected.salt,
          accountAddress: opts.smartWalletAddress,
        })
      case 'multi-owner-light':
        return toMultiOwnerLightAccount({
          client: publicClient,
          owners: [owner] as [typeof owner],
          salt: detected.salt,
          accountAddress: opts.smartWalletAddress,
        })
      case 'modular-v2-sma':
        return toModularAccountV2({
          client: publicClient,
          owner,
          salt: detected.salt,
          accountAddress: opts.smartWalletAddress,
        })
      default:
        throw new Error('Unsupported smart-account type')
    }
  })()

  const transferData = encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [opts.recipientAddress, usdcRaw],
  })

  const bundlerClient = createBundlerClient({
    client: publicClient,
    transport: http(pimlicoBundlerUrl(apiKey)),
    account,
  })

  opts.onProgress?.('Submitting UserOperation to BNB Chain (may take a minute)…')

  const userOperationHash = await bundlerClient.sendUserOperation({
    calls: [{ to: BSC_USDC, data: transferData, value: 0n }],
  })

  opts.onProgress?.('Waiting for confirmation…')
  await bundlerClient.waitForUserOperationReceipt({ hash: userOperationHash })

  return {
    userOperationHash,
    amountRaw: usdcRaw,
    recipientAddress: opts.recipientAddress,
  }
}
