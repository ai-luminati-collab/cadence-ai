import type { Metadata } from 'next'
import { BrandBrain } from './brain'

export const metadata: Metadata = { title: 'Brand Kit preview', robots: { index: false, follow: false } }

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams
  return <main><BrandBrain initial={view === 'imprint' || view === 'stack' ? view : 'orbit'} /></main>
}
