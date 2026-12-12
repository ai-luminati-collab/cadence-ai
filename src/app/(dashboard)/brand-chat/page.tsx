import LiveProofMap from '@/app/lab/chat-v3/proof-map/live'
import '@/app/lab/chat-v3/tokens.css'

export default async function Page({ searchParams }: { searchParams: Promise<{ brandId?: string }> }) {
  const { brandId } = await searchParams
  return <LiveProofMap initialBrand={typeof brandId === 'string' ? brandId : ''} />
}
