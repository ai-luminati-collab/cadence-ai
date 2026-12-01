import { redirect } from 'next/navigation'

export default function LegacyStrategyRedirectPage() {
  redirect('/studio?tab=onboarding')
}
