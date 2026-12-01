import { redirect } from 'next/navigation'

export default function LegacySettingsRedirectPage() {
  redirect('/studio?tab=onboarding')
}
