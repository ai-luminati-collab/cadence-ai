import type { Offer } from '@/lib/offers/catalog'
import type { ReelAsset } from '@/lib/reels/types'
import type { Channel } from './catalog'

export type ChannelSettings = {
  target?: string
  privacy?: string
  comments?: boolean
  duet?: boolean
  stitch?: boolean
  commercial?: boolean
  title?: string
  category?: string
  madeForKids?: boolean
  kind?: 'standard' | 'offer' | 'event' | 'product'
  start?: string
  end?: string
}

export type ChannelContent = {
  channel: Channel
  postId: string
  text: string
  title: string
  images: string[]
  video?: ReelAsset
  aiMade: boolean
  offer?: Offer
  variantId?: string
  settings: ChannelSettings
  target: string
}

export type ExpectedDelivery = { text: string; title?: string; privacy?: string; link?: string; target?: string; aiMade?: boolean; video?: boolean }
export type ChannelSubmission = { id: string; expected: ExpectedDelivery; notice?: string }
export type DeliveryCheck =
  | { status: 'pending'; message: string }
  | { status: 'failed'; message: string }
  | { status: 'published'; externalId: string | null; url: string | null; message: string; comparison: 'confirmed' | 'different' | 'unavailable' }
