export const purposes = ['Discovery', 'Consideration', 'Action', 'Retention'] as const
export type Purpose = typeof purposes[number]

type Preview = { purpose?: string; status: string; flags: { status: string }[] }

export function postsForReview<T extends Preview>(posts: T[], purpose: string) {
  const visible = posts.filter(post => !purpose || post.purpose === purpose)
  const ready = visible.filter(post => post.status === 'needs_review' && post.flags.every(flag => flag.status === 'confirmed'))
  return { visible, ready }
}
