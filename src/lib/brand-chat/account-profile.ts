import { profileLink } from '@/lib/competitors/data'

export function accountPlatform(value: string) {
  for (const platform of ['instagram', 'linkedin', 'facebook'] as const) {
    if (profileLink(platform, value)) return platform
  }
  if (/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/\w{1,15}\/?$/i.test(value)) return 'x' as const
  throw new Error('Enter a public profile link for Instagram, Facebook, LinkedIn or X.')
}
