'use client'

import { PageErrorBoundary } from '@/components/ui/PageErrorBoundary'

export default function OnboardingV2Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return <PageErrorBoundary error={error} reset={reset} pageName="Guided Brand Kickoff" />
}
