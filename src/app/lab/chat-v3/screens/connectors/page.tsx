'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import ConnectorsScreen from '../ConnectorsScreen'
import { LabShell, parseBusiness, parseState } from '../LabShell'
import { getConnectorsData } from '../sample-data'

function ConnectorsRouteInner() {
  const searchParams = useSearchParams()
  const business = parseBusiness(searchParams.get('brand'))
  const sampleState = parseState(searchParams.get('state'))
  const capture = searchParams.get('capture') === '1'
  const [lastEvent, setLastEvent] = useState('')

  const data = getConnectorsData(business, sampleState)

  return (
    <LabShell
      activeScreen="connectors"
      business={business}
      sampleState={sampleState}
      capture={capture}
      lastEvent={lastEvent}
    >
      <ConnectorsScreen
        key={`${business}-${sampleState}`}
        {...data}
        onConnect={(connectorId) => setLastEvent(`onConnect(${connectorId})`)}
        onSkipConnect={(connectorId) => setLastEvent(`onSkipConnect(${connectorId})`)}
        onFix={(connectorId, resolution) => setLastEvent(`onFix(${connectorId}, ${resolution})`)}
        onUpdateHandle={(connectorId, handle) => setLastEvent(`onUpdateHandle(${connectorId}, ${handle})`)}
        onShareHandoff={(connectorId, link) => setLastEvent(`onShareHandoff(${connectorId}${link ? `, ${link}` : ''})`)}
        onDisconnect={(connectorId) => setLastEvent(`onDisconnect(${connectorId})`)}
        onDeleteBrand={(brandId) => setLastEvent(`onDeleteBrand(${brandId})`)}
        onAskAbout={(subject) => setLastEvent(`onAskAbout(${subject.section}: ${subject.itemId})`)}
      />
    </LabShell>
  )
}

export default function ConnectorsLabPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Connectors…</div>}>
      <ConnectorsRouteInner />
    </Suspense>
  )
}
