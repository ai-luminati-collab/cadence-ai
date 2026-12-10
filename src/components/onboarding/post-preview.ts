import type { PostRequest, RequestPost, PostView } from '@/lib/v1/contract'

/** What the first-posts screen needs from a post: its contract view plus the words to show. */
export type FirstPostRead = { view: PostView; caption?: string }

export interface FirstPostAdapter {
  request: RequestPost
  read: (postId: string) => Promise<FirstPostRead>
  retry: (postId: string) => Promise<void>
  /** How often to re-read posts that are still being made. */
  pollMs: number
}

/** A post is settled once nothing is still being made for it. */
export function isSettled(view: PostView) {
  return view.state !== 'being_made'
}

// Used only with NEXT_PUBLIC_ONBOARDING_FAKES=1 (local click tests).
// Nothing here creates a job, spends picture credits, approves or schedules.
export function previewAdapter(): FirstPostAdapter {
  const drafts = new Map<string, { request: PostRequest; readyAt: number }>()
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
    return { view: { platform, format, postId, etaSeconds, state: etaSeconds > 0 ? 'being_made' : 'ready' } }
  }
  async function retry(postId: string) {
    const draft = drafts.get(postId)
    if (draft) draft.readyAt = Date.now() + 1000
  }
  return { request, read, retry, pollMs: 250 }
}

type PostResponse = {
  ok?: boolean
  error?: string
  view?: PostView | null
  row?: { content?: { outerCaption?: string; captionOptions?: string[]; innerCopyHeadline?: string } | null } | null
}

// Phase 1's real post engine. Starting a post only writes its copy: no pictures, no scheduling.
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
    const caption = content.outerCaption?.trim() || content.captionOptions?.find(Boolean)?.trim() || content.innerCopyHeadline?.trim()
    return { view: data.view, caption: caption || undefined }
  }
  async function retry(postId: string) {
    const res = await fetch('/api/studio/posts/' + encodeURIComponent(postId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'retry', brandId, kind: 'copy' }),
    })
    if (!res.ok) throw Error('I couldn’t restart that post. Try again.')
  }
  return { request, read, retry, pollMs: 2000 }
}
