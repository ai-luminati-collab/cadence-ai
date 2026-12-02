import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth/session'
import { AccountDeletion } from '@/components/studio/AccountDeletion'

export default async function AccountPage() {
  if (!await requireUser().catch(() => null)) redirect('/login')
  return <main className="mx-auto max-w-3xl space-y-4 p-6 text-sm">
    <h1 className="text-xl font-semibold">Account</h1>
    <a href="/dashboard" className="underline">Back to brands</a>
    <AccountDeletion />
  </main>
}
