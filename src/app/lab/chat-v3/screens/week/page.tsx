'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import WeekScreen from '../WeekScreen'
import { LabShell, parseBusiness, parseState } from '../LabShell'
import { getWeekData } from '../sample-data'

function WeekRouteInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const business = parseBusiness(searchParams.get('brand'))
  const sampleState = parseState(searchParams.get('state'))
  const capture = searchParams.get('capture') === '1'
  const [lastEvent, setLastEvent] = useState('')

  const data = getWeekData(business, sampleState)

  return (
    <LabShell
      activeScreen="week"
      business={business}
      sampleState={sampleState}
      capture={capture}
      lastEvent={lastEvent}
    >
      <WeekScreen
        key={`${business}-${sampleState}`}
        {...data}
        onOpenPost={(postId) => setLastEvent(`onOpenPost(${postId})`)}
        onMovePost={(postId, nextSlot) => setLastEvent(`onMovePost(${postId}, ${nextSlot})`)}
        onSharePost={(postId) => setLastEvent(`onSharePost(${postId})`)}
        onMarkNoteRead={(noteId) => setLastEvent(`onMarkNoteRead(${noteId})`)}
        onDecisionAction={(decisionId, action, note) => setLastEvent(`onDecisionAction(${decisionId}, ${action}${note ? `, ${note}` : ''})`)}
        onApplyLessonsBatch={(lessonIds) => setLastEvent(`onApplyLessonsBatch(${lessonIds.length})`)}
        onSkipLessonsBatch={(lessonIds) => setLastEvent(`onSkipLessonsBatch(${lessonIds.length})`)}
        onUndoLesson={(lessonId) => setLastEvent(`onUndoLesson(${lessonId})`)}
        onReviseGoal={(nextGoal) => setLastEvent(`onReviseGoal(${nextGoal})`)}
        onAskAbout={(subject) => setLastEvent(`onAskAbout(${subject.section}: ${subject.itemId})`)}
      />
    </LabShell>
  )
}

export default function WeekLabPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Week…</div>}>
      <WeekRouteInner />
    </Suspense>
  )
}
