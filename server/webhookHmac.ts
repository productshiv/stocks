import { createHmac, timingSafeEqual } from 'node:crypto'

/** Tatum signs webhooks with HMAC-SHA512 over JSON.stringify(body), base64-encoded. */
export function computeWebhookDigest(body: unknown, secret: string): string {
  return createHmac('sha512', secret)
    .update(JSON.stringify(body))
    .digest('base64')
}

export function verifyWebhookDigest(
  body: unknown,
  header: string | undefined,
  secret: string,
): boolean {
  if (!header || !secret) return false
  const expected = computeWebhookDigest(body, secret)
  try {
    const received = Buffer.from(header, 'utf8')
    const computed = Buffer.from(expected, 'utf8')
    return received.length === computed.length && timingSafeEqual(received, computed)
  } catch {
    return false
  }
}

export async function enableTatumWebhookHmac(
  put: (path: string, body: unknown) => Promise<void>,
  secret: string,
): Promise<void> {
  if (secret.length > 100) {
    throw new Error('WEBHOOK_HMAC_SECRET must be at most 100 characters')
  }
  await put('/v4/subscription', { hmacSecret: secret })
}
