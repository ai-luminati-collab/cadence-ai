export const CHANNELS = ['tiktok', 'youtube', 'google_business_profile', 'pinterest'] as const
export type Channel = typeof CHANNELS[number]

export const CHANNEL_NAMES: Record<Channel, string> = {
  tiktok: 'TikTok', youtube: 'YouTube Shorts', google_business_profile: 'Google Business Profile', pinterest: 'Pinterest',
}

export const isChannel = (value: unknown): value is Channel => CHANNELS.some(channel => channel === value)

export function channelEnabled(channel: Channel) {
  switch (channel) {
    case 'tiktok': return process.env.BLANC_TIKTOK_ENABLED === 'true'
    case 'youtube': return process.env.BLANC_YOUTUBE_ENABLED === 'true'
    case 'google_business_profile': return process.env.BLANC_GOOGLE_BUSINESS_PROFILE_ENABLED === 'true'
    case 'pinterest': return process.env.BLANC_PINTEREST_ENABLED === 'true'
  }
}

export const TIKTOK_PRIVATE = "TikTok posts will be private until BLANC's app passes TikTok's audit."
export const YOUTUBE_PRIVATE = "BLANC will upload privately until its YouTube project review is confirmed."
export const PINTEREST_PRIVATE = 'Pinterest Trial Pins are creator-only. Studio publishing opens after Standard access is approved.'

export function visibilityNotice(channel: Channel) {
  if (channel === 'tiktok' && process.env.BLANC_TIKTOK_AUDITED !== 'true') return TIKTOK_PRIVATE
  if (channel === 'youtube' && process.env.BLANC_YOUTUBE_REVIEWED !== 'true') return YOUTUBE_PRIVATE
  if (channel === 'pinterest' && process.env.BLANC_PINTEREST_STANDARD_ACCESS !== 'true') return PINTEREST_PRIVATE
  return null
}

export type ChannelTarget = { id: string; label: string; local?: boolean }
