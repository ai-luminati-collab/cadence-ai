import type { PostRequest, RequestPost, PostView } from '@/lib/v1/contract'

/** What the first-posts screen needs from a post: its contract view plus what to show on the card. */
export type FirstPostRead = { view: PostView; caption?: string; headline?: string; image?: string; slides?: number }

export interface FirstPostAdapter {
  request: RequestPost
  read: (postId: string) => Promise<FirstPostRead>
  retry: (postId: string) => Promise<void>
  /** Rewrite the post with the owner's note. */
  change: (postId: string, instruction: string) => Promise<void>
  /** Mark a sample the owner liked, so a later run of onboarding keeps it. */
  like: (postId: string) => Promise<void>
  /** Remove earlier unliked samples before making new ones, so re-running onboarding never stacks posts. */
  clear: () => Promise<void>
  /** How often to re-read posts that are still being made. */
  pollMs: number
}

/** A post is settled once nothing is still being made for it. */
export function isSettled(view: PostView) {
  return view.state !== 'being_made'
}

const SAMPLE: Record<string, Omit<FirstPostRead, 'view'>> = {
  static: {
    headline: 'Baked before you wake up',
    caption: 'Our ovens go on at 5am so the first loaf is still warm when you walk in. See you at the counter.',
    image: '/sample/marlow/roast.jpg',
  },
  carousel: {
    headline: 'How the morning roast is made',
    caption: 'Four steps, one cup. Swipe to see where your morning coffee starts.',
    image: '/sample/marlow/jar.jpg',
    slides: 4,
  },
  reel: {
    headline: '5am at Marlow',
    caption: 'Twenty seconds of the quietest hour of our day.',
    image: '/sample/marlow/roast.jpg',
  },
}

// Used only with NEXT_PUBLIC_ONBOARDING_FAKES=1 (local click tests).
// Nothing here creates a job, spends picture credits, approves or schedules.
export function previewAdapter(): FirstPostAdapter {
  const drafts = new Map<string, { request: PostRequest; readyAt: number; written?: boolean }>()
  const request: RequestPost = async (req) => {
    const postId = crypto.randomUUID()
    drafts.set(postId, {
      request: req,
      readyAt: Date.now() + { static: 1000, carousel: 2000, reel: 3000, text: 1000 }[req.format],
    })
    return { postId }
  }
  async function read(postId: string): Promise<FirstPostRead> {
    const draft = drafts.get(postId)
    if (!draft) throw Error('Missing draft')
    const { platform, format } = draft.request
    const etaSeconds = Math.ceil((draft.readyAt - Date.now()) / 1000)
    const view: PostView = { platform, format, postId, etaSeconds, state: etaSeconds > 0 ? 'being_made' : 'ready' }
    if (etaSeconds <= 0) draft.written = true
    // Like the real post engine, a rewrite keeps showing the last draft until the new one lands.
    return draft.written ? { view, ...SAMPLE[format] } : { view }
  }
  async function retry(postId: string) {
    const draft = drafts.get(postId)
    if (draft) draft.readyAt = Date.now() + 1000
  }
  return { request, read, retry, change: retry, like: async () => {}, clear: async () => {}, pollMs: 250 }
}

type PostResponse = {
  ok?: boolean
  error?: string
  view?: PostView | null
  row?: {
    content?: {
      outerCaption?: string
      captionOptions?: string[]
      innerCopyHeadline?: string
      generatedImageUrl?: string
      carouselSlides?: unknown[]
    } | null
  } | null
}

async function patch(postId: string, body: Record<string, unknown>, failure: string) {
  const res = await fetch('/api/studio/posts/' + encodeURIComponent(postId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw Error(failure)
}

// Phase 1's real post engine. A sample post gets its words first, then one picture. Nothing is scheduled to publish.
export function liveAdapter(brandId: string): FirstPostAdapter {
  const request: RequestPost = async (req) => {
    const res = await fetch('/api/studio/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'request', request: req }),
    })
    const data = (await res.json().catch(() => null)) as { ok?: boolean; postId?: string; error?: string } | null
    if (!res.ok || !data?.ok || !data.postId) throw Error(data?.error || 'I couldn’t start that post. Try again.')
    return { postId: data.postId }
  }
  async function read(postId: string): Promise<FirstPostRead> {
    const res = await fetch(
      '/api/studio/posts/' + encodeURIComponent(postId) + '?brandId=' + encodeURIComponent(brandId),
      { cache: 'no-store' },
    )
    const data = (await res.json().catch(() => null)) as PostResponse | null
    if (!res.ok || !data?.ok || !data.view) throw Error(data?.error || 'I couldn’t check that post. Try again.')
    const content = data.row?.content || {}
    const caption = content.outerCaption?.trim() || content.captionOptions?.find(Boolean)?.trim()
    return {
      view: data.view,
      caption: caption || undefined,
      headline: content.innerCopyHeadline?.trim() || undefined,
      image: content.generatedImageUrl || undefined,
      slides: Array.isArray(content.carouselSlides) ? content.carouselSlides.length : undefined,
    }
  }
  const retry = (postId: string) =>
    patch(postId, { action: 'retry', brandId, kind: 'copy' }, 'I couldn’t restart that post. Try again.')
  const change = (postId: string, instruction: string) =>
    patch(postId, { action: 'change', brandId, instruction }, 'I couldn’t send that change. Try again.')
  const like = (postId: string) =>
    patch(postId, { action: 'update', brandId, patch: { ownerLiked: true } }, 'I couldn’t save that. Try again.')
  async function clear() {
    const res = await fetch('/api/onboarding/samples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId }),
    })
    if (!res.ok) throw Error('I couldn’t tidy up the earlier samples.')
  }
  return { request, read, retry, change, like, clear, pollMs: 2000 }
}
