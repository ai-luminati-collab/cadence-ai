import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AuthError, requireUser } from '@/lib/auth/session'
import { chatRpc } from '@/lib/brand-chat/production'
import type { ChatHome } from '@/lib/brand-chat/workflow'
import { BrandBrain } from './brain'
import type { Mark } from './brain-data'

export const metadata: Metadata = { title: 'Brand Kit preview', robots: { index: false, follow: false } }

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; brandId?: string }> }) {
  const { view, brandId } = await searchParams
  let example: Mark | undefined
  if (brandId) {
    if (typeof brandId !== 'string' || !/^brand_chat_[a-f\d]+$/.test(brandId)) notFound()
    try {
      const { supabase } = await requireUser()
      const home = await chatRpc(supabase)<ChatHome>('read_chat_home', { p_brand_id: brandId, p_before: null })
      const kit = home.setup?.brandKit
      if (!kit) notFound()
      const logo = kit.evidence.find(source => source.type === 'Logo' && source.image)
      example = { name: home.name, image: logo?.image || '', chapters: kit.sections.map(section => ({
        title: section.name,
        detail: section.items.length ? section.items.map(item => item.detail).join('\n\n')
          : section.question || 'New lessons will appear here once they’ve been reviewed.',
        state: section.items.length === 0 ? 'empty'
          : section.items.some(item => kit.reviewQueue.includes(item.id) && !kit.reviewed.includes(item.id)) ? 'draft'
            : kit.readyAt || section.items.every(item => kit.reviewed.includes(item.id)) ? 'checked' : 'draft',
        source: kit.evidence.find(row => row.url && section.items.some(item => item.evidence.includes(row.id)))?.url,
      })) }
    } catch (error) {
      if (error instanceof AuthError || error && typeof error === 'object' && 'code' in error && error.code === '42501') notFound()
      throw error
    }
  }
  return <main><BrandBrain examples={example ? [example] : undefined} initial={view === 'imprint' || view === 'stack' ? view : 'orbit'} /></main>
}
