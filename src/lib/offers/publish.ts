import type { BrandData, CalendarPost } from '@/stores/brand'
import { addAgentItems } from '@/lib/agents/state'
import { sha256 } from '@/lib/server/secret-box'

export function noteOfferHold(brand: BrandData, post: CalendarPost, reason: string, now = Date.now()): BrandData {
  return addAgentItems(brand, [{ id: `offer-hold:${post.id}:${sha256(reason).slice(0, 16)}`, agent: 'safety',
    summary: reason, createdAt: new Date(now).toISOString(), postId: post.id }])
}

/** The source URLs were checked against the offer in the publish guard. Store a JPEG for platform upload. */
export async function prepareOfferMedia(brandId: string, media: string[], frame?: 'pin') {
  if (!media.length) return media
  const [{ default: sharp }, { getAdmin }, { readOfferPhoto }] = await Promise.all([
    import('sharp'), import('@/lib/server/admin'), import('./website'),
  ])
  const admin = getAdmin()
  if (!admin) throw new Error('Offer media storage is unavailable.')
  const storageOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://unconfigured.invalid').origin
  const rendered = await Promise.all(media.map(async url => {
    const source = new URL(url)
    if (!frame && source.origin === storageOrigin && source.pathname.startsWith('/storage/v1/object/public/brand-media/') && /\.jpe?g$/i.test(source.pathname)) return url
    const bytes = await readOfferPhoto(url)
    const upright = sharp(bytes, { limitInputPixels: 24_000_000 }).rotate()
    const sized = frame === 'pin' ? upright.resize(1000, 1500, { fit: 'contain', background: '#ffffff' })
      : upright.resize(1440, 1440, { fit: 'inside', withoutEnlargement: true })
    const image = await sized.jpeg({ quality: 95 }).toBuffer()
    const bucket = admin.storage.from('brand-media')
    const key = `offer-publish/${encodeURIComponent(brandId)}/${crypto.randomUUID()}.jpg`
    let upload = await bucket.upload(key, image, { contentType: 'image/jpeg' })
    if (upload.error && /bucket.*not found/i.test(upload.error.message)) {
      await admin.storage.createBucket('brand-media', { public: true })
      upload = await bucket.upload(key, image, { contentType: 'image/jpeg' })
    }
    if (upload.error) throw new Error('Could not save the offer photo for publishing.')
    return bucket.getPublicUrl(key).data.publicUrl
  }))
  return rendered
}
