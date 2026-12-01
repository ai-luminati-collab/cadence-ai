import crypto from 'node:crypto'
import type { NextRequest } from 'next/server'

const decode = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')

/** The Meta user id, only if Meta really signed this request. */
export function verifySignedRequest(signed: string, secret: string | undefined): string | null {
  const [sig, payload] = signed.split('.')
  if (!secret || !sig || !payload) return null
  const expected = crypto.createHmac('sha256', secret).update(payload).digest()
  const actual = decode(sig)
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null
  try {
    const json = JSON.parse(decode(payload).toString('utf8'))
    return typeof json?.user_id === 'string' || typeof json?.user_id === 'number' ? String(json.user_id) : null
  } catch {
    return null
  }
}

export async function readMetaUser(req: NextRequest): Promise<string | null> {
  const type = req.headers.get('content-type') || ''
  const signed = /form/.test(type)
    ? String((await req.formData().catch(() => new FormData())).get('signed_request') || '')
    : String(((await req.json().catch(() => ({}))) as { signed_request?: string }).signed_request || '')
  return verifySignedRequest(signed, process.env.META_APP_SECRET?.trim())
}
