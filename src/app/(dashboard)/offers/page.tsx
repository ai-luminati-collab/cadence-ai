'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

/**
 * The standalone Offers section has been retired; products entered in onboarding
 * remain the single source of truth (existing offer data stays untouched in DB).
 */
export default function OffersPage() {
  const router = useRouter()

  useEffect(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
    const brandId = params?.get('brandId')
    router.replace(brandId ? `/studio?brandId=${encodeURIComponent(brandId)}` : '/studio')
  }, [router])

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="text-center space-y-3">
        <p className="text-sm">Products are managed in onboarding and Brand Settings.</p>
        <Link href="/studio" className="text-sm underline">
          Go to Studio
        </Link>
      </div>
    </main>
  )
}
