import { redirect } from 'next/navigation'
import LiveProofMap from '@/app/lab/chat-v3/proof-map/live'
import '@/app/lab/chat-v3/tokens.css'

export default async function Page({ searchParams }: { searchParams: Promise<{ brandId?: string; postId?: string }> }) {
  const { brandId, postId } = await searchParams
  if (typeof brandId === 'string' && /^brand_chat_[a-f\d]+$/.test(brandId)
    && typeof postId === 'string' && /^post_chat_[a-f\d]+$/.test(postId)) {
    redirect('/studio?' + new URLSearchParams({ brandId, tab: 'chat', postId }))
  }
  return <LiveProofMap initialBrand={typeof brandId === 'string' ? brandId : ''} />
}
