import { redirect } from 'next/navigation'

export default function PerformanceRedirectPage() {
  redirect('/studio?tab=performance')
}
