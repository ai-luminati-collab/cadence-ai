import { redirect } from 'next/navigation'

export default function SettingsRedirectPage() {
  redirect('/studio?tab=settings')
}
