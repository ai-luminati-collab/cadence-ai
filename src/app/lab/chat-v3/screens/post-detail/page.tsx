'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import PostDetailScreen from '../PostDetailScreen'
import { LabShell, parseBusiness, parseState } from '../LabShell'
import { getPostDetailData } from '../sample-data'

function PostDetailRouteInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const business = parseBusiness(searchParams.get('brand'))
  const sampleState = parseState(searchParams.get('state'))
  const capture = searchParams.get('capture') === '1'
  const [lastEvent, setLastEvent] = useState('')

  const data = getPostDetailData(business, sampleState)

  function navTo(path: string) {
    const params = new URLSearchParams({ brand: business, state: sampleState })
    if (capture) params.set('capture', '1')
    router.push(`${path}?${params.toString()}`)
  }

  return (
    <LabShell
      activeScreen="post-detail"
      business={business}
      sampleState={sampleState}
      capture={capture}
      lastEvent={lastEvent}
    >
      <PostDetailScreen
        key={`${business}-${sampleState}`}
        {...data}
        onBack={() => {
          setLastEvent('onBack()')
          navTo('/lab/chat-v3/screens/week')
        }}
        onApproveException={(postId) => setLastEvent(`onApproveException(${postId})`)}
        onOpenMonthApproval={() => {
          setLastEvent('onOpenMonthApproval()')
          navTo('/lab/chat-v3/screens/month')
        }}
        onSaveCaption={(postId) => setLastEvent(`onSaveCaption(${postId})`)}
        onRequestChange={(postId, req) => setLastEvent(`onRequestChange(${postId}, ${req.slice(0, 28)})`)}
        onSwapPicture={(postId, altId) => setLastEvent(`onSwapPicture(${postId}, ${altId})`)}
        onUseMyPhoto={(postId, payload) => setLastEvent(`onUseMyPhoto(${postId}, ${payload.label})`)}
        onMoveSlot={(postId, slotId) => setLastEvent(`onMoveSlot(${postId}, ${slotId})`)}
        onRemovePost={(postId) => setLastEvent(`onRemovePost(${postId})`)}
        onRestorePost={(postId) => setLastEvent(`onRestorePost(${postId})`)}
        onShareNow={(postId, link) => setLastEvent(`onShareNow(${postId}${link ? `, ${link}` : ''})`)}
        onCarryLessonForward={(postId) => setLastEvent(`onCarryLessonForward(${postId})`)}
        onUndo={(actionId) => setLastEvent(`onUndo(${actionId})`)}
        onAskAbout={(subject) => setLastEvent(`onAskAbout(${subject.section}: ${subject.itemId})`)}
      />
    </LabShell>
  )
}

export default function PostDetailLabPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Post detail…</div>}>
      <PostDetailRouteInner />
    </Suspense>
  )
}
