import type { CalendarPost, NiksChatMessage } from '@/stores/brand'
import { explainIssue } from '@/lib/owner-facts'

export const postThreadId = (postId: string) => 'post:' + postId

export function postThreadMessages(post: CalendarPost, approved: boolean): NiksChatMessage[] {
  const stamp = post.verificationReport?.checkedAt || post.ownerFacts?.at(-1)?.createdAt || new Date().toISOString()
  const msg = (id: string, content: string, deskLabel?: string): NiksChatMessage => ({
    id, content, deskLabel, mode: 'blanc', role: deskLabel ? 'niks' : 'user', createdAt: stamp,
  })
  const seed = (post.ownerFacts || []).map((fact, i) => ({
    ...msg('fact:' + fact.createdAt + ':' + i, fact.text), createdAt: fact.createdAt,
  }))
  if (post.pendingQuestions?.length) seed.push(msg('questions:' + stamp, post.pendingQuestions.join('\n'), 'Questions'))
  if (post.outerCaption) seed.push(msg('draft:' + stamp, post.outerCaption, 'BLANC'))
  if (post.verificationReport) {
    const notes = post.verificationReport.issues.map(explainIssue)
    seed.push(msg('check:' + stamp, notes.join('\n') || (post.verificationReport.passed ? 'The draft passed its checks.' : 'This draft needs a new check.'), 'Checker'))
  }
  if (approved) seed.push(msg('approved:' + stamp, 'You approved this draft.', 'BLANC'))
  return seed
}
