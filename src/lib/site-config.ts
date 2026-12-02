/**
 * Facts the marketing site shows. Anything left null is not shown, so the page never says
 * more than is true. Set `price` only when there is a real price to publish.
 */
export const SITE = {
  name: 'Blanc',
  url: process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app',
  contactEmail: 'yashranka.sk@gmail.com',
  price: null as null | { amount: string; per: string; note: string },
}

/** Where the website typed on the home page waits until onboarding reads it. */
export const START_SITE_KEY = 'blanc_start_site'
