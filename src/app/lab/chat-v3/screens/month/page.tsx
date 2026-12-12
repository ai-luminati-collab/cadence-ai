'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import MonthScreen from '../MonthScreen'
import { LabShell, parseBusiness, parseState } from '../LabShell'
import { getMonthData } from '../sample-data'

function MonthRouteInner() {
  const searchParams = useSearchParams()
  const business = parseBusiness(searchParams.get('brand'))
  const sampleState = parseState(searchParams.get('state'))
  const capture = searchParams.get('capture') === '1'
  const [lastEvent, setLastEvent] = useState('')

  const data = getMonthData(business, sampleState)

  return (
    <LabShell
      activeScreen="month"
      business={business}
      sampleState={sampleState}
      capture={capture}
      lastEvent={lastEvent}
    >
      <MonthScreen
        key={`${business}-${sampleState}`}
        {...data}
        onApproveBatch={(postIds) => setLastEvent(`onApproveBatch(${postIds.length} posts)`)}
        onUndoApproveBatch={() => setLastEvent('onUndoApproveBatch()')}
        onResolveFlag={(flagId, action, note) => setLastEvent(`onResolveFlag(${flagId}, ${action}${note ? `, ${note}` : ''})`)}
        onOpenPost={(postId) => setLastEvent(`onOpenPost(${postId})`)}
        onRethinkSubmit={(reason) => setLastEvent(`onRethinkSubmit(${reason.slice(0, 32)})`)}
        onRethinkDecision={(decision) => setLastEvent(`onRethinkDecision(${decision})`)}
        onIdeaAction={(ideaId, action) => setLastEvent(`onIdeaAction(${ideaId}, ${action})`)}
        onOpenNextMonth={() => setLastEvent('onOpenNextMonth()')}
        onAskAbout={(subject) => setLastEvent(`onAskAbout(${subject.section}: ${subject.itemId})`)}
      />
    </LabShell>
  )
}

export default function MonthLabPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Month…</div>}>
      <MonthRouteInner />
    </Suspense>
  )
}
