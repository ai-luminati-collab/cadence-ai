import type { MetadataRoute } from 'next'

const base = process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/studio', '/dashboard', '/onboarding', '/auth/'] },
    sitemap: `${base}/sitemap.xml`,
  }
}
