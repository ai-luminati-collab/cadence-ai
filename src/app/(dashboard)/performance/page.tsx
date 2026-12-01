import { redirect } from 'next/navigation'

export default function LegacyPerformanceRedirectPage() {
  redirect('/studio?tab=onboarding')
}
