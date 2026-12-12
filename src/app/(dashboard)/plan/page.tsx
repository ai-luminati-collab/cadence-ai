'use client'
import { useEffect, useState } from 'react'
import { useBrandStore, syncBrandsFromServer } from '@/stores/brand'
import { Plan } from '@/components/plan/Plan'
import { networks } from '@/lib/plan/model'
import { fake } from '@/components/onboarding/owner'
import { Logo } from '@/components/site/chrome'
export default function PlanPage() {
  const [id, set] = useState<string | null>()
  const info = useBrandStore((s) => (id ? s.brands[id]?.brandInfo : null))
  useEffect(() => {
    async function load() {
      if (!fake) await syncBrandsFromServer()
      const store = useBrandStore.getState()
      set(new URLSearchParams(location.search).get('brandId') || store.activeBrandId)
    }
    void load().catch(() => set(null))
  }, [])
  return (
    <main className="day">
      <div className="wrap">
        <header>
          <Logo />
          {id && <a href={'/studio?tab=calendar&brandId=' + encodeURIComponent(id)}>Calendar</a>}
        </header>
        {id && info ? (
          <Plan
            key={id}
            seed={{
              brandId: id,
              goal: 'stay_consistent',
              pushProducts: [],
              industry: info.industry,
              linked: networks.filter(
                (k) => info.platformHandles?.[k] || info.platforms.some((p) => p.toLowerCase() === k),
              ),
              peers: info.competitorHandles || [],
              involvement: 'every_post',
            }}
          />
        ) : id === undefined ? (
          <p>I’m getting your plan. Give me a few seconds.</p>
        ) : (
          <a href="/dashboard">Choose a brand</a>
        )}
      </div>
    </main>
  )
}
