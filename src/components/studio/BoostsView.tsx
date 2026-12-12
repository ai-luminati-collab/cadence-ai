'use client'

import { BillingMessage } from './BillingMessage'

import { useEffect, useState, type FormEvent } from 'react'
import { boostObjectives, currencyFactor, type BoostInsights, type BoostQuote } from '@/lib/boosts/rules'

type Account = { id: string; name: string; currency: string; defaults: { dailyBudget: number; days: number } }
type Post = { id: string; title: string; platform: string }
type Campaign = { id: string; status: string; quote: BoostQuote; pause_reason: string | null; insights: BoostInsights | null }
type Panel = {
  settings: { account_id: string; currency: string; market: string; monthly_cap: number; target_cost: number } | null;
  ads: Account[]; posts: Post[]; campaigns: Campaign[]; connected: boolean; adsAvailable: boolean;
}
const header = { 'Content-Type': 'application/json' }
const button = 'rounded border px-3 py-1.5 disabled:opacity-50'
const field = 'block rounded border bg-transparent px-2 py-1'
const money = (minor: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency })
  .format(minor / currencyFactor(currency))
const objectiveLabels = { engagement: 'Post engagement', profile: 'Instagram profile visits', traffic: 'Traffic to the offer', messages: 'Messages' }
const campaignLabels: Record<string, string> = { active: 'Submitted to Meta', provisioning: 'Setting up', attention: 'Check in Ads Manager',
  pausing: 'Pausing', paused: 'Paused', resuming: 'Resuming', ended: 'Ended' }

export function BoostsView({ brandId, startingPostId, startingPlatform }: { brandId: string; startingPostId?: string; startingPlatform?: string }) {
  const [data, setData] = useState<Panel | null>(null)
  const [accountId, setAccountId] = useState('')
  const [market, setMarket] = useState('')
  const [monthly, setMonthly] = useState('')
  const [target, setTarget] = useState('')
  const [postIndex, setPostIndex] = useState('')
  const [objective, setObjective] = useState<BoostQuote['objective']>('engagement')
  const [age, setAge] = useState('18')
  const [daily, setDaily] = useState('')
  const [days, setDays] = useState('3')
  const [card, setCard] = useState<{ id: string; quote: BoostQuote } | null>(null)
  const [version, reload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const [disabled, setDisabled] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const abort = new AbortController()
    const query = new URLSearchParams({ brandId })
    setLoading(true)
    setDisabled(false)
    setError('')
    void fetch('/api/boosts?' + query, { signal: abort.signal }).then(async res => {
      const panel = await res.json().catch(() => ({}))
      if (abort.signal.aborted) return
      if (res.ok && panel.enabled === false) {
        setDisabled(true)
        setLoading(false)
        return
      }
      if (!res.ok) throw new Error(panel.error || 'Connect Instagram and a Meta ad account under Connectors to boost posts here.')
      const settings = panel.settings as Panel['settings']
      const account = (panel.ads as Account[]).find(item => item.id === settings?.account_id) || panel.ads[0] as Account | undefined
      setData(panel)
      setAccountId(account?.id || '')
      setMarket(settings?.market || '')
      setMonthly(settings ? String(settings.monthly_cap / currencyFactor(settings.currency)) : '')
      setTarget(settings ? String(settings.target_cost / currencyFactor(settings.currency)) : '')
      setDaily(account ? String(account.defaults.dailyBudget / currencyFactor(account.currency)) : '')
      const index = (panel.posts as Post[]).findIndex(post => post.id === startingPostId && post.platform === startingPlatform)
      if (index >= 0) setPostIndex(String(index))
      setLoading(false)
    }).catch(cause => {
      if (!abort.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Connect Instagram and a Meta ad account under Connectors to boost posts here.')
        setLoading(false)
      }
    })
    return () => abort.abort()
  }, [brandId, startingPostId, startingPlatform, version])

  async function action(payload: Record<string, unknown>, then: (result: { id: string; quote: BoostQuote }) => void) {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const response = await fetch('/api/boosts', { method: 'POST', headers: header, body: JSON.stringify({ brandId, ...payload }) })
      const result = await response.json()
      if (!response.ok) {
        if (response.status === 502) { setCard(null); reload(value => value + 1) }
        throw new Error(result.error || 'This boost request could not finish.')
      }
      then(result)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This boost request could not finish.') }
    finally { setBusy(false) }
  }

  const account = data?.ads.find(item => item.id === accountId)
  const paying = data?.ads.find(item => item.id === data.settings?.account_id)
  const post = postIndex === '' ? undefined : data?.posts[Number(postIndex)]
  const minor = (value: string, currency: string) => Math.round(Number(value) * currencyFactor(currency))
  function settings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account) return
    void action({ action: 'settings', accountId, market, monthlyCap: minor(monthly, account.currency), targetCost: minor(target, account.currency) },
      () => { reload(value => value + 1); setStatus('Boost settings saved.') })
  }
  function getCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!post || !paying || !data?.settings) return
    void action({ action: 'quote', postId: post.id, platform: post.platform,
      settings: { objective, dailyBudget: minor(daily, paying.currency), days: Number(days), audience: { country: data.settings.market, ageMin: Number(age) } } },
    setCard)
  }
  const q = card?.quote
  const audienceName = q && new Intl.DisplayNames(['en'], { type: 'region' }).of(q.audience.country)
  return <section className="mx-auto w-full max-w-3xl space-y-5 p-5" aria-label="Boosts">
    <h1 className="text-xl font-semibold">Boosts</h1>
    {loading && !disabled && !error && !data && <p className="text-sm text-[var(--studio-ink-muted)]">Loading boosts...</p>}
    {disabled && (
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4" data-testid="boosts-empty-state">
        <p className="text-sm font-medium">Connect Instagram and a Meta ad account under Connectors to boost posts here.</p>
      </div>
    )}
    {error && (
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-1" data-testid="boosts-empty-state">
        <p className="text-sm font-medium">Connect Instagram and a Meta ad account under Connectors to boost posts here.</p>
        <p role="alert" className="text-xs text-[var(--studio-ink-muted)]"><BillingMessage text={error} /></p>
      </div>
    )}
    {status && <p role="status">{status}</p>}
    {data && !data.connected && <p>Connect the brand’s Meta Page under Connectors.</p>}
    {data?.connected && !data.adsAvailable && <p>Meta ad accounts are unavailable. Check the connection’s ads permissions.</p>}
    {data?.adsAvailable && !data.ads.length && <p>No active Meta ad account was shared.</p>}
    {!!data?.ads.length && !card && <details open={!data.settings}>
      <summary className="cursor-pointer font-medium">Paying account and limits</summary>
      <form onSubmit={settings} className="mt-3 flex flex-wrap items-end gap-3">
        <label>Meta ad account<select className={field} value={accountId} onChange={e => setAccountId(e.target.value)} required>
          {data.ads.map(item => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}</select></label>
        <label>Audience country code<input className={field + ' w-24'} placeholder="IN" value={market} onChange={e => setMarket(e.target.value.toUpperCase())} required pattern="[A-Z]{2}" maxLength={2} /></label>
        <label>Monthly cap ({account?.currency})<input className={field + ' w-32'} type="number" step="any" min="0.01" value={monthly} onChange={e => setMonthly(e.target.value)} required /></label>
        <label>Target cost per result ({account?.currency})<input className={field + ' w-32'} type="number" step="any" min="0.01" value={target} onChange={e => setTarget(e.target.value)} required /></label>
        <button className={button} disabled={busy}>Save limits</button>
      </form>
    </details>}
    {paying && !card && <form onSubmit={getCard} className="space-y-3 rounded border p-4">
      <h2 className="font-medium">Review a boost</h2>
      <label className="block">Published post<select className={field + ' max-w-full'} value={postIndex} onChange={e => {
        const next = e.target.value
        setPostIndex(next)
        if (objective === 'profile' && data?.posts[Number(next)]?.platform !== 'instagram') setObjective('engagement')
      }} required>
        <option value="">Choose a post</option>{data?.posts.map((item, i) => <option key={item.id + item.platform} value={i}>{item.title} · {item.platform}</option>)}</select></label>
      <div className="flex flex-wrap gap-3">
        <label>Objective<select className={field} value={objective} onChange={e => setObjective(e.target.value as typeof objective)}>
          {boostObjectives.filter(item => item !== 'profile' || post?.platform === 'instagram').map(item => <option key={item} value={item}>{objectiveLabels[item]}</option>)}</select></label>
        <label>Daily budget ({paying.currency})<input className={field + ' w-28'} type="number" step="any" min="0.01" value={daily} onChange={e => setDaily(e.target.value)} required /></label>
        <label>Days<input className={field + ' w-20'} type="number" min="1" max="14" value={days} onChange={e => setDays(e.target.value)} required /></label>
        <label>Minimum age<input className={field + ' w-24'} type="number" min="18" max="65" value={age} onChange={e => setAge(e.target.value)} required /></label>
      </div>
      <button className={button} disabled={busy}>Review settings</button>
    </form>}
    {card && q && <section className="space-y-3 rounded border p-4" aria-label="Boost approval">
      <h2 className="font-semibold">{q.title}</h2>
      {q.url && /^https:\/\/(?:www\.)?(?:facebook|instagram)\.com\//i.test(q.url) && <a href={q.url} className="underline" target="_blank" rel="noreferrer">See the published post</a>}
      {q.copy && <p className="whitespace-pre-wrap break-words">{q.copy}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt>Objective</dt><dd>{objectiveLabels[q.objective]}{q.destination && <p className="break-all">{q.destination}</p>}</dd>
        <dt>Daily budget</dt><dd>{money(q.dailyBudget, q.currency)} per day on average for {q.days} {q.days === 1 ? 'day' : 'days'}</dd>
        <dt>Maximum ad spend</dt><dd>{money(q.dailyBudget * q.days, q.currency)}</dd>
        <dt>Audience</dt><dd>People aged {q.audience.ageMin} and up in {audienceName}, on {q.platform}. No interest filters.</dd>
        <dt>Potential reach</dt><dd>{q.reach ? q.reach.map(value => value.toLocaleString()).join(' to ') + ' people (estimated by Meta)' : 'Meta did not return an estimate.'}</dd>
        <dt>Paying account</dt><dd>{q.accountName} · {q.accountId} · {q.currency}</dd>
        <dt>Schedule</dt><dd>{new Date(q.startsAt).toLocaleString()} to {new Date(q.endsAt).toLocaleString()}</dd>
      </dl>
      {q.warnings.length > 0 && <p role="status">Meta may restrict this post for {q.warnings.join(', ')}.</p>}
      <div className="flex gap-2">
        <button className={button + ' font-semibold'} disabled={busy} onClick={() => void action({ action: 'approve', id: card.id }, () => {
          setCard(null); reload(value => value + 1); setStatus('Boost submitted to Meta.')
        })}>Boost</button>
        <button className={button} disabled={busy} onClick={() => void action({ action: 'decline', id: card.id }, () => setCard(null))}>Change</button>
        <button className={button} disabled={busy} onClick={() => void action({ action: 'decline', id: card.id }, () => {
          setCard(null); setPostIndex(''); setStatus('Boost declined.')
        })}>Not now</button>
      </div>
    </section>}
    {!!data?.campaigns.length && <section className="space-y-3">
      <h2 className="font-medium">Recent boosts</h2>
      {data.campaigns.map(campaign => <article key={campaign.id} className="rounded border p-3">
        <strong>{campaign.quote.title}</strong><p>{campaignLabels[campaign.status]}</p>
        {campaign.pause_reason && <p>{campaign.pause_reason}</p>}
        {campaign.insights && <p>{money(campaign.insights.spend, campaign.quote.currency)} spent
          {campaign.insights.reach !== null && ' · ' + campaign.insights.reach + ' reached (Meta estimate)'}
          {campaign.insights.results !== null && ' · ' + campaign.insights.results + ' results'}
          {!!campaign.insights.results && ' · ' + money(campaign.insights.spend / campaign.insights.results, campaign.quote.currency) + ' per result'}
          {campaign.insights.negative !== null && ' · ' + campaign.insights.negative + ' negative actions'}</p>}
        {campaign.status === 'paused' && <button className={button} disabled={busy} onClick={() => void action({ action: 'resume', id: campaign.id }, () => {
          reload(value => value + 1); setStatus('Resume submitted to Meta.')
        })}>Resume boost</button>}
      </article>)}
    </section>}
  </section>
}
