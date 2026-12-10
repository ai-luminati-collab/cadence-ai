/**
 * Next.js sends server actions from one browser one at a time, so a slow one (a 2-minute calendar, an Apify pull)
 * holds up every check and save behind it. These routes run the same exported server actions over plain HTTP,
 * which the browser sends side by side. Same functions, same sign-in and access checks inside each one.
 */
export async function parallelCall<T>(route: '/api/onboarding/run' | '/api/studio/run', job: string, ...args: unknown[]): Promise<T> {
  const timeoutMs = job === 'verifyPostAction' ? 120_000 : 300_000
  return parallelCallWithOptions<T>(route, job, args, { timeoutMs })
}

export async function parallelCallWithOptions<T>(
  route: '/api/onboarding/run' | '/api/studio/run',
  job: string,
  args: unknown[],
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<T> {
  const timeout = options?.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined
  const signal = options?.signal && timeout ? AbortSignal.any([options.signal, timeout]) : (options?.signal || timeout)
  const response = await fetch(route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ job, args }),
    ...(signal ? { signal } : {}),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json || !('result' in json)) throw new Error(json?.error || 'Could not reach BLANC. Try again.')
  return json.result as T
}

/** Server side of parallelCall: parses the body and calls one of the listed jobs. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function runListedJob(req: Request, jobs: Record<string, (...args: any[]) => Promise<unknown>>, maxBytes = 400_000) {
  const text = await req.text().catch(() => '')
  if (!text || text.length > maxBytes) return Response.json({ error: 'Bad request.' }, { status: 400 })
  let body: { job?: unknown; args?: unknown }
  try { body = JSON.parse(text) } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }) }
  const job = typeof body.job === 'string' && Object.hasOwn(jobs, body.job) ? jobs[body.job] : null
  if (!job || !Array.isArray(body.args) || body.args.length > 6) return Response.json({ error: 'Bad request.' }, { status: 400 })
  // JSON has no undefined: a skipped argument arrives as null and goes back to undefined, as the action expects.
  try {
    const result = await job(...body.args.map(value => value === null ? undefined : value))
    return Response.json({ result: result === undefined ? null : result })
  } catch (error) {
    // Next.js redirects (sign-in) travel as thrown errors and must keep going; anything else becomes a plain message.
    if (error && typeof error === 'object' && 'digest' in error && String((error as { digest: unknown }).digest).startsWith('NEXT_')) throw error
    const message = error instanceof Error ? error.message : ''
    if (/unauthori[sz]ed|sign in|not signed|auth/i.test(message)) return Response.json({ error: 'Sign in again to continue.' }, { status: 401 })
    console.error('[BLANC:parallel-call]', message.slice(0, 300))
    return Response.json({ error: 'Could not finish that. Try again.' }, { status: 500 })
  }
}
