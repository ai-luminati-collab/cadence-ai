import React from 'react'
import { createClient } from '@/lib/supabase/server'
import { BlancLandingPage } from '@/components/landing/BlancLandingPage'

export default async function HomePage() {
  let isSignedIn = false
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    isSignedIn = Boolean(user)
  } catch {
    isSignedIn = false
  }

  return <BlancLandingPage isSignedIn={isSignedIn} />
}
