import crypto from 'node:crypto'

/**
 * AES-256-GCM for account tokens. The key is CONNECTION_ENC_KEY, or is derived from the Supabase
 * service key so nothing new has to be configured. Changing that key means reconnecting accounts.
 */
function key(): Buffer {
  const secret = process.env.CONNECTION_ENC_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!secret) throw new Error('No encryption key available.')
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'blanc', 'brand-connections-v1', 32))
}

export function seal(plain: string, context: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv)
  cipher.setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join('.')
}

/** Null when the text was changed, belongs to another brand, or the key changed. */
export function open(sealed: string, context: string): string | null {
  try {
    const [v, iv, tag, body] = sealed.split('.')
    if (v !== 'v1') return null
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'))
    decipher.setAAD(Buffer.from(context))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

export const sha256 = (text: string) => crypto.createHash('sha256').update(text).digest('hex')

export const secretLookup = (text: string, context: string) =>
  crypto.createHmac('sha256', key()).update(JSON.stringify([context, text])).digest('hex')
