import { createBelief, updateBelief, addEvidence, endBelief, type BeliefInput } from '@/actions/beliefs'
import type { OwnerQuestion } from '@/lib/v1/contract'
import { flushBrandSync } from '@/lib/sync/brandSync'
import { useBrandStore } from '@/stores/brand'
export const fake = process.env.NEXT_PUBLIC_ONBOARDING_FAKES === '1'
export async function sync() {
  if (!fake && !(await flushBrandSync(useBrandStore.getState().brands))) throw Error('Sync failed')
}
export async function api<T>(part: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/onboarding/' + part, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: signal || AbortSignal.timeout(20000),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw Object.assign(Error(body?.error || 'Could not save'), { status: response.status })
  }
  return response.json()
}
export async function ask(q: OwnerQuestion, status: OwnerQuestion['status'], answer?: OwnerQuestion['answer']) {
  if (fake) {
    sessionStorage.setItem(q.id, JSON.stringify({ ...q, status, answer }))
    if (q.savesTo?.belief && status === 'answered')
      return remember(q.brandId, {
        ...q.savesTo.belief,
        status: 'active',
        origin: 'user',
        scope: { field: q.savesTo.belief.polarity === 'avoid' ? 'Never' : undefined },
        statement: [...(answer?.values || []), answer?.text].filter(Boolean).join(', '),
      })
    return
  }
  // One quiet retry: a cold server or a dropped connection shouldn't stop the owner mid-answer.
  for (let attempt = 0; ; attempt++) {
    try {
      return (await api<{ beliefId?: string }>('questions', { q, status, answer })).beliefId
    } catch (e) {
      const code = (e as { status?: number }).status
      if (attempt >= 1 || (code && code < 500)) throw e
      await new Promise((r) => setTimeout(r, 1200))
    }
  }
}
export async function remember(brandId: string, input: BeliefInput) {
  if (fake) {
    const id = crypto.randomUUID()
    sessionStorage.setItem(id, JSON.stringify({ id, brandId, ...input }))
    return id
  }
  const r = await createBelief(brandId, {
    origin: 'user',
    status: 'active',
    evidence: [{ sourceType: 'user' }],
    ...input,
  })
  if (!r.ok) throw Error('Save failed')
  return r.data.id
}
export async function revise(id: string, statement?: string) {
  if (fake) {
    sessionStorage.setItem(
      id,
      JSON.stringify({
        ...JSON.parse(sessionStorage.getItem(id) || '{}'),
        statement,
        status: statement ? 'active' : 'retired',
        evidence: [{ sourceType: 'user' }],
      }),
    )
    return
  }
  if (statement) {
    const r = await updateBelief(id, { statement, status: 'active', confidence: 1 }, 'Owner reviewed this line')
    if (!r.ok || !(await addEvidence(id, { sourceType: 'user', note: statement })).ok) throw Error('Save failed')
  } else if (!(await endBelief(id, 'Owner removed this finding')).ok) throw Error('Save failed')
}
