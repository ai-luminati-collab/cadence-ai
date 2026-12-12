'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import HomeScreen from '../HomeScreen'
import { LabShell, parseBusiness, parseState } from '../LabShell'
import { getHomeData } from '../sample-data'

function HomeRouteInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const business = parseBusiness(searchParams.get('brand'))
  const sampleState = parseState(searchParams.get('state'))
  const capture = searchParams.get('capture') === '1'
  const [lastEvent, setLastEvent] = useState('')

  const data = getHomeData(business, sampleState)

  function navTo(path: string) {
    const params = new URLSearchParams({ brand: business, state: sampleState })
    if (capture) params.set('capture', '1')
    router.push(`${path}?${params.toString()}`)
  }

  return (
    <LabShell
      activeScreen="home"
      business={business}
      sampleState={sampleState}
      capture={capture}
      lastEvent={lastEvent}
    >
      <HomeScreen
        key={`${business}-${sampleState}`}
        {...data}
        onAskAbout={(subject) => setLastEvent(`onAskAbout(${subject.section}: ${subject.itemId})`)}
        onOpenPost={(postId) => setLastEvent(`onOpenPost(${postId})`)}
        onOpenWeek={() => {
          setLastEvent('onOpenWeek()')
          navTo('/lab/chat-v3/screens/week')
        }}
        onOpenConnectors={(connectorId) => {
          setLastEvent(`onOpenConnectors(${connectorId ?? 'all'})`)
          navTo('/lab/chat-v3/screens/connectors')
        }}
        onDoneTask={(taskId, answer) => setLastEvent(`onDoneTask(${taskId}${answer ? `, ${answer}` : ''})`)}
        onSkipTask={(taskId) => setLastEvent(`onSkipTask(${taskId})`)}
        onUndo={(receiptId) => setLastEvent(`onUndo(${receiptId})`)}
        onMakeMoreLikeThis={(postId) => setLastEvent(`onMakeMoreLikeThis(${postId})`)}
        onAddExperiment={(postId) => setLastEvent(`onAddExperiment(${postId})`)}
        onCompetitorAction={(competitorId, action) => setLastEvent(`onCompetitorAction(${competitorId}, ${action})`)}
        onConnectorAction={(connectorId, action) => setLastEvent(`onConnectorAction(${connectorId}, ${action})`)}
        onRetryJob={(activityId) => setLastEvent(`onRetryJob(${activityId})`)}
        onToggleAgent={(agentId, enabled) => setLastEvent(`onToggleAgent(${agentId}, ${enabled})`)}
        onSendMessage={(msg, subject) => setLastEvent(`onSendMessage(${subject ? subject.section + ': ' : ''}${msg.slice(0, 32)})`)}
        onPause={(mode, untilDate) => setLastEvent(`onPause(${mode}${untilDate ? `, ${untilDate}` : ''})`)}
        onResume={() => setLastEvent('onResume()')}
        onShareNow={(postId) => setLastEvent(`onShareNow(${postId})`)}
        onMovePost={(postId, slot) => setLastEvent(`onMovePost(${postId}, ${slot})`)}
      />
    </LabShell>
  )
}

export default function HomeLabPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Home…</div>}>
      <HomeRouteInner />
    </Suspense>
  )
}
