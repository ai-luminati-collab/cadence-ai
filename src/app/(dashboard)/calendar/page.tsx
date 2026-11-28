import { redirect } from 'next/navigation'

export default function CalendarRedirectPage() {
  redirect('/studio?tab=calendar')
}
