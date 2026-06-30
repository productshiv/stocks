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
import { privateKeyToAccount } from 'viem/accounts'
import { bsc } from 'viem/chains'
import type { TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { USDC_BY_CHAIN, BSC_MAINNET } from './chains.js'
import { erc20Decimals, humanAmountToRaw, tatumRpcUrl } from './evmRpc.js'
import { resolveEvmOwnerPrivateKey } from './bscOwnerKey.js'

const erc20Abi = [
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

function pimlicoApiKey(): string | null {
  const key = process.env.PIMLICO_API_KEY ?? process.env.VITE_PIMLICO_API_KEY
  return key?.trim() || null
}

export function pimlicoBundlerConfigured(): boolean {
  return pimlicoApiKey() != null
}

function detectSmartAccount(ownerAddress: Address, smartWalletAddress: Address): AccountCandidate | null {
  const owner = getAddress(ownerAddress)
  const target = getAddress(smartWalletAddress)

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

async function buildSmartAccount(
  candidate: AccountCandidate,
  publicClient: ReturnType<typeof createBscPublicClient>,
  owner: ReturnType<typeof privateKeyToAccount>,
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

function createBscPublicClient(tatumApiKey: string) {
  return createPublicClient({
    chain: bsc,
    transport: http(tatumRpcUrl(BSC_MAINNET, tatumApiKey)),
  })
}

function pimlicoBundlerUrl(apiKey: string): string {
  return `https://api.pimlico.io/v2/56/rpc?apikey=${encodeURIComponent(apiKey)}`
}

/**
 * BSC AA withdraw via Pimlico bundler + Tatum RPC.
 * Portal/Tatum enclave always hits Alchemy userOp builder on chain 56 (not configured).
 * Funds sit on the smart-wallet address; owner MPC key signs the userOp; BNB on SCW pays gas.
 */
export async function executeBscBundlerWithdraw(opts: {
  sdk: TatumWalletsSdk
  clientId: string
  secp256k1SigningShare: string
  ed25519SigningShare: string
  smartWalletAddress: string
  token: string
  toAddress: string
  amount: string
  apiKey: string
}): Promise<string> {
  const pimlicoKey = pimlicoApiKey()
  if (!pimlicoKey) {
    throw new Error(
      'BSC smart-wallet withdraw needs a Pimlico bundler (PIMLICO_API_KEY on server). '
      + 'Portal\'s BSC AA relay is not enabled by Tatum.',
    )
  }

  const evmPrivateKey = await resolveEvmOwnerPrivateKey({
    sdk: opts.sdk,
    clientId: opts.clientId,
    secp256k1SigningShare: opts.secp256k1SigningShare,
    ed25519SigningShare: opts.ed25519SigningShare,
  })

  const owner = privateKeyToAccount(evmPrivateKey)
  const smartWalletAddress = getAddress(opts.smartWalletAddress)
  const recipient = getAddress(opts.toAddress)

  const detected = detectSmartAccount(owner.address, smartWalletAddress)
  if (!detected) {
    throw new Error(
      'Could not match your BNB Chain smart-wallet layout to a known account-abstraction factory. '
      + 'Ask Tatum to enable BSC signing for your client, or use Export private key → Rescue USDC.',
    )
  }

  const publicClient = createBscPublicClient(opts.apiKey)
  const bnbWei = await publicClient.getBalance({ address: smartWalletAddress })
  if (bnbWei < 10_000_000_000_000n) {
    const have = Number(bnbWei) / 1e18
    throw new Error(
      `Not enough BNB for gas on your smart wallet (have ${have.toFixed(6)} BNB).`,
    )
  }

  let calls: Array<{ to: Address; data?: Hex; value?: bigint }>
  if (opts.token === 'NATIVE') {
    const amountWei = humanAmountToRaw(opts.amount, 18)
    calls = [{ to: recipient, value: amountWei, data: '0x' }]
  } else {
    const decimals = await erc20Decimals(BSC_MAINNET, opts.apiKey, opts.token)
    const amountRaw = humanAmountToRaw(opts.amount, decimals)
    const transferData = encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [recipient, amountRaw],
    })
    calls = [{ to: getAddress(opts.token), data: transferData, value: 0n }]
  }

  console.log(
    `[withdraw] BSC Pimlico userOp owner=${owner.address.slice(0, 10)}… `
    + `scw=${smartWalletAddress.slice(0, 10)}… bnb=${Number(bnbWei) / 1e18}`,
  )

  const account = await buildSmartAccount(detected, publicClient, owner, smartWalletAddress)
  const bundlerClient = createBundlerClient({
    client: publicClient,
    transport: http(pimlicoBundlerUrl(pimlicoKey)),
    account,
  })

  const userOpHash = await bundlerClient.sendUserOperation({ calls })
  const receipt = await bundlerClient.waitForUserOperationReceipt({ hash: userOpHash })
  const txHash = receipt.receipt.transactionHash
  if (!txHash) throw new Error('Bundler did not return a transaction hash')
  return txHash
}

export function bscUsdcContract(): string {
  return USDC_BY_CHAIN[BSC_MAINNET] ?? '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d'
}
