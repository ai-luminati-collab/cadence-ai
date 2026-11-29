import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
  return Buffer.from(normalized + pad, 'base64')
}

function parseMetaSignedRequest(signedRequest: string, appSecret?: string): { user_id?: string } | null {
  const parts = signedRequest.split('.')
  if (parts.length !== 2) return null
  const [encodedSig, encodedPayload] = parts

  if (appSecret) {
    const expectedSig = crypto
      .createHmac('sha256', appSecret)
      .update(encodedPayload)
      .digest()
    const actualSig = decodeBase64Url(encodedSig)
    if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
      return null
    }
  }

  try {
    const json = JSON.parse(decodeBase64Url(encodedPayload).toString('utf8'))
    return typeof json === 'object' && json !== null ? json : null
  } catch {
    return null
  }
}

/**
 * Official Meta Data Deletion Request Callback (`POST /api/auth/meta/data-deletion`).
 * Returns `{ url, confirmation_code }` as required by Meta App Review.
 */
export async function POST(req: NextRequest) {
  const origin = req.nextUrl.origin
  let signedRequest = ''

  try {
    const contentType = req.headers.get('content-type') || ''
    if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const form = await req.formData()
      signedRequest = String(form.get('signed_request') || '')
    } else {
      const body = await req.json().catch(() => ({}))
      signedRequest = String(body?.signed_request || '')
    }
  } catch {
    signedRequest = ''
  }

  const appSecret = process.env.META_APP_SECRET?.trim()
  if (signedRequest && appSecret) {
    const parsed = parseMetaSignedRequest(signedRequest, appSecret)
    if (!parsed) {
      return NextResponse.json({ error: 'Invalid signed_request signature.' }, { status: 400 })
    }
  }

  const confirmationCode = `blanc_del_${crypto.randomBytes(6).toString('hex')}`
  return NextResponse.json({
    url: `${origin}/data-deletion?code=${confirmationCode}`,
    confirmation_code: confirmationCode,
  })
}

export async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL('/data-deletion', req.nextUrl.origin))
}
