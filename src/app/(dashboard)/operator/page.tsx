import { notFound } from 'next/navigation'
import { getAdmin } from '@/lib/server/admin'
import { operatorAccess, operatorBrands } from '@/lib/monitoring/operator'
import { OperatorPause } from './pause'

export const dynamic = 'force-dynamic'
const labels: Record<string, string> = { brands: 'Brands', channels: 'Channels', reelsPerMonth: 'Monthly reels',
  seats: 'Seats', monthlyAiBudgetEur: 'Monthly AI budget (€)' }

export default async function OperatorPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  if (!await operatorAccess()) notFound()
  const db = getAdmin()
  const page = Number((await searchParams).page ?? '1')
  if (!Number.isSafeInteger(page) || page < 1 || page > 40_000) notFound()
  const brands = db ? await operatorBrands(db, (page - 1) * 25) : []
  return <main className="mx-auto max-w-6xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Operator hub</h1>
    {!db && <p>The operator hub is unavailable.</p>}
    {db && !brands.length && <p>No brands on this page.</p>}
    {brands.map(brand => <article key={brand.id} className="space-y-2 rounded-lg border p-4">
      <h2 className="text-lg font-medium">{brand.name}</h2>
      <p className="text-sm">{brand.id}</p>
      <p>{brand.billing.plan || 'Plan unavailable'} · {brand.billing.access.replaceAll('_', ' ')}</p>
      {brand.billing.usage && <dl className="grid gap-2 md:grid-cols-5">{Object.entries(brand.billing.usage).map(([key, used]) =>
        <div key={key}><dt>{labels[key]}</dt><dd>{used ?? 'Unavailable'} / {brand.billing.limits?.[key as keyof typeof brand.billing.limits]}</dd></div>)}</dl>}
      {brand.billing.limits && <p>Inbox auto-send {brand.billing.limits.inboxAutoSend ? 'included' : 'unavailable'} · Boosts {brand.billing.limits.boosts ? 'included' : 'unavailable'}</p>}
      <p>Last activity {brand.lastActivity ? new Date(brand.lastActivity).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'unavailable'}</p>
      <p>Errors in the last seven days · {brand.errors ?? 'Unavailable'}</p>
      <div>Integration health
        {brand.integrations?.length ? <ul>{brand.integrations.map(row => <li key={row.channel}>{row.channel.replaceAll('_', ' ')} · {row.status} · checked {row.checked_at.slice(0, 10)}</li>)}</ul>
          : <p>No checks recorded.</p>}
      </div>
      <OperatorPause brandId={brand.id} paused={brand.paused} />
    </article>)}
    <nav aria-label="Brand pages" className="flex gap-4">
      {page > 1 && <a className="underline" href={'/operator?page=' + (page - 1)}>Previous</a>}
      {brands.length === 25 && <a className="underline" href={'/operator?page=' + (page + 1)}>Next</a>}
    </nav>
  </main>
}
