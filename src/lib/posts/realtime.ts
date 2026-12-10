'use client'

import { useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { OwnerQuestion } from '@/lib/v1/contract'
import { mapOwnerQuestionRow, type OwnerQuestionRow, type PostJobRow, type PostRow } from './types'

export interface BrandPostsRealtimeCallbacks {
  onPostChange?: (event: 'INSERT' | 'UPDATE' | 'DELETE', row: PostRow | null, oldId?: string) => void
  onJobChange?: (event: 'INSERT' | 'UPDATE' | 'DELETE', row: PostJobRow | null, oldId?: string) => void
  onQuestionChange?: (event: 'INSERT' | 'UPDATE' | 'DELETE', question: OwnerQuestion | null, oldId?: string) => void
}

/**
 * Phase 1, Item E:
 * Subscribe to Supabase Realtime on `posts`, `post_jobs`, and `owner_questions` for one brand.
 * Replaces polling loops — never reads `brand_documents` in a timer.
 */
export function useBrandPostsRealtime(
  brandId: string | null | undefined,
  callbacks: BrandPostsRealtimeCallbacks,
): void {
  const cbRef = useRef(callbacks)
  useEffect(() => {
    cbRef.current = callbacks
  }, [callbacks])

  useEffect(() => {
    if (!brandId) return
    let supabase: ReturnType<typeof createClient> | null = null
    try {
      supabase = createClient()
    } catch {
      return
    }
    if (!supabase || typeof supabase.channel !== 'function') return

    const channel = supabase
      .channel(`blanc-brand-posts:${brandId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'posts', filter: `brand_id=eq.${brandId}` },
        (payload) => {
          const event = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE'
          const nextRow = (payload.new && Object.keys(payload.new).length ? payload.new : null) as PostRow | null
          const oldId = (payload.old as { id?: string } | null)?.id
          cbRef.current.onPostChange?.(event, nextRow, oldId)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_jobs', filter: `brand_id=eq.${brandId}` },
        (payload) => {
          const event = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE'
          const nextRow = (payload.new && Object.keys(payload.new).length ? payload.new : null) as PostJobRow | null
          const oldId = (payload.old as { id?: string } | null)?.id
          cbRef.current.onJobChange?.(event, nextRow, oldId)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'owner_questions', filter: `brand_id=eq.${brandId}` },
        (payload) => {
          const event = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE'
          const rawNew = (payload.new && Object.keys(payload.new).length ? payload.new : null) as OwnerQuestionRow | null
          const oldId = (payload.old as { id?: string } | null)?.id
          cbRef.current.onQuestionChange?.(event, rawNew ? mapOwnerQuestionRow(rawNew) : null, oldId)
        },
      )
      .subscribe()

    return () => {
      if (supabase && typeof supabase.removeChannel === 'function') {
        void supabase.removeChannel(channel)
      }
    }
  }, [brandId])
}
