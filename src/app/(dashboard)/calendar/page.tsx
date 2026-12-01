import { redirect } from 'next/navigation'

export default function LegacyCalendarRedirectPage() {
  redirect('/studio?tab=calendar')
}
