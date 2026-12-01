import crypto from 'node:crypto'

/** True only for a recent request signed by Slack. Without a secret nothing is accepted. */
export function verifySlackSignature(raw: string, timestamp: string | null, signature: string | null, secret: string | undefined, now = Date.now()): boolean {
  if (!secret || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false
  const a = Buffer.from(`v0=${crypto.createHmac('sha256', secret).update(`v0:${timestamp}:${raw}`).digest('hex')}`)
  const b = Buffer.from(signature)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
