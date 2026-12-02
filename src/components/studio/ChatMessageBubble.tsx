'use client'

import React from 'react'
import { Calendar } from 'lucide-react'
import type { NiksChatMessage } from '@/stores/brand'
import { PresentationPreviewCard } from '@/components/studio/PresentationPreviewCard'

interface ChatMessageBubbleProps {
  message: NiksChatMessage
  compact?: boolean
  onOpenCalendar?: () => void
  onOpenPost?: (id: string) => void
  onOpenVisual?: (id: string) => void
  children?: React.ReactNode
}

export function ChatMessageBubble({ message, compact = false, onOpenCalendar, onOpenPost, onOpenVisual, children }: ChatMessageBubbleProps) {
  const updatedCalendarTrace = message.toolTrace?.some(
    (t) => t.tool === 'manage_calendar_posts' && t.status === 'ok'
  )

  return (
    <div
      className={
        compact
          ? 'rounded-xl border p-3 text-xs leading-relaxed space-y-2'
          : `rounded-2xl border p-4 max-w-3xl text-xs leading-relaxed ${message.role === 'user' ? 'ml-auto' : ''}`
      }
      style={
        message.role === 'user'
          ? {
              backgroundColor: 'var(--studio-accent)',
              color: 'var(--studio-accent-ink)',
              borderColor: 'var(--studio-accent)',
            }
          : {
              backgroundColor: compact ? 'var(--studio-bg)' : 'var(--studio-surface)',
              borderColor: 'var(--studio-border)',
            }
      }
    >
      {message.role !== 'user' && (
        <div
          className="text-[10px] font-mono uppercase tracking-wider mb-1"
          style={{ color: 'var(--studio-ink-muted)' }}
        >
          {message.deskLabel || 'BLANC'}
        </div>
      )}

      {message.toolTrace && message.toolTrace.length > 0 && (
        <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-1.5 mb-2'}`}>
          {message.toolTrace.map((t) => (
            <span
              key={t.id}
              className={`${compact ? 'px-1.5 py-0.5 rounded' : 'px-2 py-0.5 rounded-md'} border text-[10px] font-mono`}
              style={{
                borderColor: t.status === 'ok' ? 'var(--studio-border-strong)' : 'var(--studio-warn-border)',
                backgroundColor: compact ? 'var(--studio-surface)' : 'var(--studio-bg)',
                color: t.status === 'ok' ? 'var(--studio-ink-muted)' : 'var(--studio-warn-ink)',
              }}
            >
              {t.tool}: {t.summary}
            </span>
          ))}
        </div>
      )}

      <div className="whitespace-pre-wrap">{message.content}</div>
      {children}

      {message.visualPostId && onOpenVisual && <button type="button" className="mt-2 underline" onClick={() => onOpenVisual(message.visualPostId!)}>Open picture in Studio</button>}
      {message.linkedTaskId && onOpenPost && <button type="button" className="mt-2 underline" onClick={() => onOpenPost(message.linkedTaskId!)}>Open post thread</button>}

      {updatedCalendarTrace && onOpenCalendar && (
        <div className="pt-2.5">
          <button
            type="button"
            onClick={onOpenCalendar}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
          >
            <Calendar className="w-3.5 h-3.5" /> Open Updated Calendar
          </button>
        </div>
      )}

      {message.generatedPresentation && <PresentationPreviewCard deck={message.generatedPresentation} />}
    </div>
  )
}
