import type { PostRequest, RequestPost, PostView } from '@/lib/v1/contract'

// Replace this adapter with AG's request, view and edit methods together.
// Nothing here creates a job, spends picture credits, approves or schedules.
export function previewAdapter() {
  const drafts = new Map<string, { request: PostRequest; readyAt: number }>()
  const request: RequestPost = async (req) => {
    const postId = crypto.randomUUID()
    drafts.set(postId, {
      request: req,
      readyAt: Date.now() + { static: 1000, carousel: 2000, reel: 3000, text: 1000 }[req.format],
    })
    return { postId }
  }
  function view(postId: string): PostView {
    const draft = drafts.get(postId)
    if (!draft) throw Error('Missing draft')
    const { platform, format } = draft.request
    const etaSeconds = Math.ceil((draft.readyAt - Date.now()) / 1000)
    return { platform, format, postId, etaSeconds, state: etaSeconds > 0 ? 'being_made' : 'ready' }
  }
  return { request, view }
}
