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
  getAddress,
  http,
  type Address,
  type Hex,
} from 'viem'
import { createBundlerClient } from 'viem/account-abstraction'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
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

type AccountCandidate =
  | { kind: 'light'; version: LightAccountVersion<'LightAccount'>; salt: bigint }
  | { kind: 'multi-owner-light'; salt: bigint }
  | { kind: 'modular-v2-sma'; salt: bigint; implementation: Address }
  | { kind: 'modular-v2-ma'; salt: bigint; implementation: Address; entityId: number }

function eqAddr(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

function normalizeAddress(addr: string): Address {
  return getAddress(addr)
}

/** Brute-force common Alchemy smart-account layouts until one matches the app wallet address. */
export function detectSmartAccount(
  ownerAddress: Address,
  smartWalletAddress: Address,
): AccountCandidate | null {
  const owner = normalizeAddress(ownerAddress)
  const target = normalizeAddress(smartWalletAddress)

  const lightVersions = Object.keys(AccountVersionRegistry.LightAccount) as LightAccountVersion<'LightAccount'>[]
  for (const version of lightVersions) {
    for (let salt = 0n; salt <= 64n; salt++) {
      const predicted = predictLightAccountAddress({ version, salt, ownerAddress: owner })
      if (eqAddr(predicted, target)) return { kind: 'light', version, salt }
    }
  }

  for (let salt = 0n; salt <= 64n; salt++) {
    const predicted = predictMultiOwnerLightAccountAddress({ salt, ownerAddresses: [owner] })
    if (eqAddr(predicted, target)) return { kind: 'multi-owner-light', salt }
  }

  const impls = [
    DefaultAddress.SMAV2_BYTECODE,
    DefaultAddress.SMAV2_STORAGE,
    DefaultAddress.SMAV2_7702,
  ] as const
  for (const implementation of impls) {
    for (let salt = 0n; salt <= 64n; salt++) {
      const predicted = predictModularAccountV2Address({
        factoryAddress: DefaultAddress.MAV2_FACTORY,
        implementationAddress: implementation,
        salt,
        type: 'SMA',
        ownerAddress: owner,
      })
      if (eqAddr(predicted, target)) return { kind: 'modular-v2-sma', salt, implementation }
      for (let entityId = 0; entityId <= 8; entityId++) {
        const ma = predictModularAccountV2Address({
          factoryAddress: DefaultAddress.MAV2_FACTORY,
          implementationAddress: implementation,
          salt,
          type: 'MA',
          ownerAddress: owner,
          entityId,
        })
        if (eqAddr(ma, target)) {
          return { kind: 'modular-v2-ma', salt, implementation, entityId }
        }
      }
    }
  }

  return null
}

function* defaultAccountCandidates(): Generator<AccountCandidate> {
  const lightVersions = Object.keys(AccountVersionRegistry.LightAccount) as LightAccountVersion<'LightAccount'>[]
  for (const version of lightVersions) {
    for (let salt = 0n; salt <= 8n; salt++) {
      yield { kind: 'light', version, salt }
    }
  }
  for (let salt = 0n; salt <= 8n; salt++) {
    yield { kind: 'multi-owner-light', salt }
  }
  for (const implementation of [DefaultAddress.SMAV2_BYTECODE, DefaultAddress.SMAV2_STORAGE, DefaultAddress.SMAV2_7702]) {
    for (let salt = 0n; salt <= 8n; salt++) {
      yield { kind: 'modular-v2-sma', salt, implementation }
      for (let entityId = 0; entityId <= 4; entityId++) {
        yield { kind: 'modular-v2-ma', salt, implementation, entityId }
      }
    }
  }
}

function candidateKey(c: AccountCandidate): string {
  switch (c.kind) {
    case 'light':
      return `light:${c.version}:${c.salt.toString()}`
    case 'multi-owner-light':
      return `mol:${c.salt.toString()}`
    case 'modular-v2-sma':
      return `sma:${c.implementation}:${c.salt.toString()}`
    case 'modular-v2-ma':
      return `ma:${c.implementation}:${c.salt.toString()}:${c.entityId}`
  }
}

function* rescueCandidates(
  owner: Address,
  target: Address,
): Generator<AccountCandidate> {
  const detected = detectSmartAccount(owner, target)
  if (detected) yield detected
  const seen = new Set<string>()
  if (detected) seen.add(candidateKey(detected))
  for (const candidate of defaultAccountCandidates()) {
    const id = candidateKey(candidate)
    if (!seen.has(id)) {
      seen.add(id)
      yield candidate
    }
  }
}

async function buildSmartAccount(
  candidate: AccountCandidate,
  publicClient: ReturnType<typeof bscPublicClient>,
  owner: PrivateKeyAccount,
  smartWalletAddress: Address,
) {
  switch (candidate.kind) {
    case 'light':
      return toLightAccount({
        client: publicClient,
        owner,
        version: candidate.version,
        salt: candidate.salt,
        accountAddress: smartWalletAddress,
      })
    case 'multi-owner-light':
      return toMultiOwnerLightAccount({
        client: publicClient,
        owners: [owner] as [typeof owner],
        salt: candidate.salt,
        accountAddress: smartWalletAddress,
      })
    case 'modular-v2-sma':
      return toModularAccountV2({
        client: publicClient,
        owner,
        salt: candidate.salt,
        implementationAddress: candidate.implementation,
        accountAddress: smartWalletAddress,
      })
    case 'modular-v2-ma':
      return toModularAccountV2({
        client: publicClient,
        owner,
        salt: candidate.salt,
        implementationAddress: candidate.implementation,
        signerEntity: { entityId: candidate.entityId, isGlobalValidation: true },
        accountAddress: smartWalletAddress,
      })
    default:
      throw new Error('Unsupported smart-account type')
  }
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
  const smartWalletAddress = normalizeAddress(opts.smartWalletAddress)
  const recipientAddress = normalizeAddress(opts.recipientAddress)

  const publicClient = bscPublicClient()
  const apiKey = pimlicoApiKey()

  const usdcRaw = await readUsdcBalance(publicClient, smartWalletAddress)
  if (usdcRaw <= 0n) {
    throw new Error('No USDC left on your BNB Chain smart wallet.')
  }

  const bnbWei = await readBnbBalance(publicClient, smartWalletAddress)
  if (bnbWei < 10_000_000_000_000n) {
    const have = Number(bnbWei) / 1e18
    throw new Error(
      `Not enough BNB for gas on your smart wallet (have ${have.toFixed(6)} BNB). `
      + 'Send a little more BNB to your app address on BNB Chain, then retry.',
    )
  }

  const transferData = encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [recipientAddress, usdcRaw],
  })

  const candidates = [...rescueCandidates(owner.address, smartWalletAddress)]
  opts.onProgress?.(
    candidates[0] && detectSmartAccount(owner.address, smartWalletAddress)
      ? 'Matched smart-wallet type — submitting transfer…'
      : 'No standard match — trying account-abstraction layouts (this can take a minute)…',
  )

  let lastErr: unknown
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]!
    if (i > 0 && i % 5 === 0) {
      opts.onProgress?.(`Trying layout ${i + 1}/${candidates.length}…`)
    }
    try {
      const account = await buildSmartAccount(candidate, publicClient, owner, smartWalletAddress)
      const bundlerClient = createBundlerClient({
        client: publicClient,
        transport: http(pimlicoBundlerUrl(apiKey)),
        account,
      })
      const userOperationHash = await bundlerClient.sendUserOperation({
        calls: [{ to: BSC_USDC, data: transferData, value: 0n }],
      })
      opts.onProgress?.('Waiting for confirmation…')
      await bundlerClient.waitForUserOperationReceipt({ hash: userOperationHash })
      return {
        userOperationHash,
        amountRaw: usdcRaw,
        recipientAddress,
      }
    } catch (err) {
      lastErr = err
    }
  }

  const hint = lastErr instanceof Error ? lastErr.message.slice(0, 180) : 'bundler rejected all layouts'
  throw new Error(
    'Could not move USDC with your exported owner key — your app address has no contract on BNB Chain yet '
    + '(normal for gasless wallets) but Tatum\'s layout did not match standard types. '
    + 'Try "Withdraw with MPC password" below first. (' + hint + ')',
  )
}
