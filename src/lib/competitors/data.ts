import type { CompetitorHandle } from '@/stores/brand'

export type CompetitorPlatform = 'instagram' | 'linkedin' | 'facebook'
export interface CompetitorPost {
  link: string
  date: string
  format: string
  firstLine?: string
  likes?: number
  comments?: number
  views?: number
  accountMedian?: number
  picture?: string      // thumbnail URL from the platform; these links expire after some days
}

declare module '@/stores/brand' {
  interface CompetitorHandle {
    approvedAt?: string
    posts?: CompetitorPost[]
    followers?: number
    medians?: Partial<Record<CompetitorPlatform, number>>
  }
}

export function profileLink(platform: CompetitorPlatform, value: string): string | null {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    const parts = url.pathname.split('/').filter(Boolean)
    if (platform === 'instagram' && host === 'instagram.com' && parts.length === 1 &&
      /^[A-Za-z0-9._]{1,30}$/.test(parts[0]) && !/^(?:p|reel|stories|explore|accounts)$/i.test(parts[0])) {
      return 'https://www.instagram.com/' + parts[0].toLowerCase() + '/'
    }
    if (platform === 'linkedin' && host === 'linkedin.com' && parts.length === 2 &&
      ['company','in'].includes(parts[0]) && /^[\w-]{2,100}$/.test(parts[1])) {
      return 'https://www.linkedin.com/' + parts.join('/') + '/'
    }
    if (platform === 'facebook' && ['facebook.com', 'm.facebook.com'].includes(host) && parts.length === 1 &&
      /^[A-Za-z0-9.-]{3,100}$/.test(parts[0]) && !/^(?:profile\.php|groups|people|pages|watch|reel|events|marketplace|login|sharer|share)$/i.test(parts[0])) {
      return 'https://www.facebook.com/' + parts[0] + '/'
    }
  } catch {}
  return null
}

export function postLink(value: string): { url: string; platform: CompetitorPlatform } | null {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    const host = url.hostname.replace(/^www\./, '')
    if (host === 'facebook.com' && /^\/(?:[\w.-]+\/(?:posts|videos)\/[\w-]+|reel\/\d+)\/?$/.test(url.pathname)) {
      return { url: 'https://www.facebook.com' + url.pathname.replace(/\/$/, ''), platform: 'facebook' }
    }
    if (host === 'instagram.com' && /^\/(?:p|reel|tv)\/[\w-]+\/?$/.test(url.pathname)) {
      return { url: 'https://www.instagram.com' + url.pathname.replace(/\/$/, ''), platform: 'instagram' }
    }
    if (/^(?:[a-z]{2,3}\.)?linkedin\.com$/.test(host) && /^\/(?:posts\/[\w%.-]+|feed\/update\/urn:li:[\w:-]+)\/?$/.test(url.pathname)) {
      return { url: 'https://www.linkedin.com' + url.pathname.replace(/\/$/, ''), platform: 'linkedin' }
    }
  } catch {}
  return null
}

export function formatName(value: string) {
  const name = value.toLowerCase().trim()
  if (['image','photo','static','single image'].includes(name)) return 'Static'
  if (['carousel','carousel_album','document','sidecar'].includes(name)) return 'Carousel'
  if (['reel','reels','short'].includes(name)) return 'Reel'
  if (['video','text','story','thread'].includes(name)) return name[0].toUpperCase() + name.slice(1)
  return null
}

export const approvedCompetitors = (competitors: CompetitorHandle[] = []) =>
  competitors.filter(item => item.approvedAt && (profileLink('instagram', item.handles.instagram || '') ||
    profileLink('linkedin', item.handles.linkedin || '') || profileLink('facebook', item.handles.facebook || '')))
