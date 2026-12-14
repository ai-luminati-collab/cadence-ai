import { notFound } from 'next/navigation'
import { gistPreview } from '@/lib/brand-chat/review-budget'
import { Review } from './review'

export const dynamic = 'force-dynamic'

export default async function Page({ searchParams }: { searchParams: Promise<{ brandId?: string }> }) {
  if (!gistPreview()) notFound()
  return <Review brandId={(await searchParams).brandId || ''} />
}
