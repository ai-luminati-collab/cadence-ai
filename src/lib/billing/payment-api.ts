export async function razorpay(path: string, body?: Record<string, unknown>, method = body ? 'POST' : 'GET') {
  const id = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!id || !secret) throw new Error('Razorpay is not configured.')
  const res = await fetch('https://api.razorpay.com/v1/' + path, { method, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error('Razorpay refused the request.')
  return res.json() as Promise<{ id?: string; short_url?: string; current_end?: number }>
}

export async function paddle(path: string, body?: Record<string, unknown>, method = body ? 'POST' : 'GET') {
  const key = process.env.PADDLE_API_KEY
  if (!key) throw new Error('Paddle is not configured.')
  const base = process.env.PADDLE_ENV === 'production' ? 'https://api.paddle.com/' : 'https://sandbox-api.paddle.com/'
  const res = await fetch(base + path, { method, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error('Paddle refused the request.')
  return res.json()
}

