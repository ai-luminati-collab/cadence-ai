'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import BrandKitScreen from '../BrandKitScreen'
import { LabShell, parseBusiness, parseState } from '../LabShell'
import { getBrandKitData } from '../sample-data'

function BrandKitRouteInner() {
  const searchParams = useSearchParams()
  const business = parseBusiness(searchParams.get('brand'))
  const sampleState = parseState(searchParams.get('state'))
  const capture = searchParams.get('capture') === '1'
  const [lastEvent, setLastEvent] = useState('')

  const data = getBrandKitData(business, sampleState)

  return (
    <LabShell
      activeScreen="brand-kit"
      business={business}
      sampleState={sampleState}
      capture={capture}
      lastEvent={lastEvent}
    >
      <BrandKitScreen
        key={`${business}-${sampleState}`}
        {...data}
        onSelectSection={(sectionId) => setLastEvent(`onSelectSection(${sectionId})`)}
        onAddItem={(sectionId, item) => setLastEvent(`onAddItem(${sectionId}, ${item.title})`)}
        onEditItem={(sectionId, itemId, updated) => setLastEvent(`onEditItem(${sectionId}, ${itemId}, ${updated.title})`)}
        onRemoveItem={(sectionId, itemId) => setLastEvent(`onRemoveItem(${sectionId}, ${itemId})`)}
        onReviewDecision={(sectionId, itemId, decision) => setLastEvent(`onReviewDecision(${sectionId}, ${itemId}, ${decision})`)}
        onFinishReview={() => setLastEvent('onFinishReview()')}
        onUndoRule={(itemId) => setLastEvent(`onUndoRule(${itemId})`)}
        onProductAction={(productId, action) => setLastEvent(`onProductAction(${productId}, ${action})`)}
        onAskAbout={(subject) => setLastEvent(`onAskAbout(${subject.section}: ${subject.itemId})`)}
      />
    </LabShell>
  )
}

export default function BrandKitLabPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Brand Kit…</div>}>
      <BrandKitRouteInner />
    </Suspense>
  )
}
