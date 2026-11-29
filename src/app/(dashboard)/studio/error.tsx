'use client'

import { PageErrorBoundary } from '@/components/ui/PageErrorBoundary'

export default function StudioError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return <PageErrorBoundary error={error} reset={reset} pageName="BLANC Studio" />
}
