import type { MetadataRoute } from 'next'

const base = process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app'

export default function sitemap(): MetadataRoute.Sitemap {
  return ['', '/docs', '/privacy', '/terms', '/data-deletion'].map((path) => ({ url: `${base}${path}` }))
}
