import { redirect } from 'next/navigation'

export default function LegacyTrendsRedirectPage() {
  redirect('/studio?tab=calendar')
}
