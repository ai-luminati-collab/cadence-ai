export class ChannelError extends Error {
  readonly code: string
  readonly uncertain: boolean

  constructor(message: string, code = '', uncertain = false) {
    super(message)
    this.code = code
    this.uncertain = uncertain
  }
}

export function channelFetch(url: string | URL, options: RequestInit = {}, transport: typeof fetch = fetch, timeout = 12_000) {
  return transport(url, { ...options, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout) })
}

export function jsonRequest(token: string, value?: unknown, method = 'POST'): RequestInit {
  return { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(value !== undefined ? { body: JSON.stringify(value) } : {}) }
}

export function mediaSite(url: string, prefix: string | undefined): URL | null {
  try {
    const file = new URL(url)
    const base = new URL(prefix || '')
    const path = base.pathname.endsWith('/') ? base.pathname : base.pathname + '/'
    return file.protocol === 'https:' && !file.username && !file.password && !file.hash && file.origin === base.origin &&
      file.pathname.startsWith(path) && !/%(?:2f|5c)/i.test(file.pathname) ? file : null
  } catch { return null }
}

export async function getVideoBytes(url: string, transport: typeof fetch = fetch) {
  const root = process.env.NEXT_PUBLIC_SUPABASE_URL
  const media = root && mediaSite(url, new URL('/storage/v1/object/public/reel-renders/', root).href)
  if (!media) throw new ChannelError('The checked reel is outside BLANC’s media storage.')
  const response = await channelFetch(media, {}, transport, 15_000)
  const max = 48_000_000
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) {
    throw new ChannelError('The checked reel is unavailable or too large to upload.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.length
      if (length > max) throw new ChannelError('The checked reel is too large to upload.')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  if (!length) throw new ChannelError('The checked reel is empty.')
  return new Uint8Array(Buffer.concat(chunks, length))
}
