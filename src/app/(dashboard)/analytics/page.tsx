import { redirect } from 'next/navigation'

export default function AnalyticsRedirectPage() {
  redirect('/studio?tab=performance')
}
