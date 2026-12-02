import type { BrandInfo } from '@/stores/brand'
import { offerFacts, readOffers } from '@/lib/offers/catalog'

export function buildProductContext(info: Pick<BrandInfo, 'brandType' | 'offers' | 'uploadedDocs' | 'productImages'>): string {
  const offers = readOffers(info).filter(offer => !offer.removedAt && offer.focus !== 'rest')
  return [info.brandType && `Business type: ${info.brandType}`,
    offers.length && 'Offer facts (use only these for catalog claims, prices, variants and links):',
    ...offers.slice(0, 50).map(offer => [offer.type, ...offerFacts(offer), offer.targetSegment,
      offer.claimsBanned.length && `Forbidden claims: ${offer.claimsBanned.join(', ')}`].filter(Boolean).join(' | ')),
    ...(!offers.length ? (info.uploadedDocs || []).map(doc => doc.extractedContent) : []),
  ].filter(Boolean).join('\n')
}
