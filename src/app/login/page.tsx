import { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { LoginForm } from './components/login-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Sign In | BLANC',
  description: 'Sign in to BLANC Autonomous Creative Agency OS so your brands, 3D Brand Brain, and calendars stay synced in the cloud.',
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-black text-white px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0A0A0A] px-8 py-10 shadow-2xl space-y-8">
        <div className="text-center space-y-3">
          <Link href="/" className="inline-flex items-center justify-center gap-2.5">
            <Image
              src="/blanc-logo.svg"
              alt="BLANC"
              width={36}
              height={36}
              className="rounded-lg border border-white/15"
            />
            <span className="text-lg font-semibold tracking-[0.2em] uppercase text-white">BLANC</span>
          </Link>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-white">Sign in to your workspace</h1>
            <p className="text-xs text-white/60 leading-relaxed">
              Your brands, 3D Brand Brain, strategy decks, and calendars are saved permanently to your cloud database.
            </p>
          </div>
        </div>

        <LoginForm />

        <div className="pt-4 border-t border-white/10 flex items-center justify-center gap-5 text-[11px] font-mono text-white/45">
          <Link href="/" className="hover:text-white">Home</Link>
          <Link href="/privacy" className="hover:text-white">Privacy</Link>
          <Link href="/terms" className="hover:text-white">Terms</Link>
        </div>
      </div>
    </div>
  )
}
