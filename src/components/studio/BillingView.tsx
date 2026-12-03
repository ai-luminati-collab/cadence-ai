'use client'

import Script from 'next/script'
import { useEffect, useState, type FormEvent } from 'react'
import type { PlanLimits } from '@/lib/billing/plans'

type Choice = { currency: string; interval: 'month' | 'year'; amount: number; provider: 'razorpay' | 'paddle' }
type Card = { id: string; name: string; price: string; limits: PlanLimits; choices: Choice[] }
type PaddleCheckout = { provider: 'paddle'; clientToken: string; environment: 'sandbox' | 'production';
  items: { priceId: string; quantity: number }[]; customData: Record<string, string> }
type PaddleSdk = {
  Environment: { set(mode: 'sandbox'): void }
  Initialize(options: { token: string; eventCallback(event: { name: string }): void }): void
  Checkout: { open(options: Pick<PaddleCheckout, 'items' | 'customData'> & { settings: { displayMode: 'overlay' } }): void }
}
type BillingWindow = Window & { Paddle?: PaddleSdk; blancPaddleInitialized?: boolean; blancPaddleCompleted?: () => void }
export type BillingStatus = { enabled: boolean; access?: 'full' | 'grace' | 'read_only'; reason?: string; endsAt?: string
  status?: string; plan?: { id: string; name: string }; canManage?: boolean; gstin?: string | null; plans?: Card[]
  subscription?: { cancelPending: boolean; provider: Choice['provider'] } | null }
const date = (value?: string) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value)) : ''
const border = 'rounded-lg border border-[var(--studio-border)] p-4'
const button = 'rounded-md border border-[var(--studio-border-strong)] px-3 py-2 disabled:opacity-50'

export function useBillingStatus(brandId?: string | null) {
  const [current, setCurrent] = useState<{ brand: string; status: BillingStatus }>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!brandId) return
    const controller = new AbortController()
    void fetch('/api/billing?' + new URLSearchParams({ brandId }), { signal: controller.signal })
      .then(async response => response.ok ? response.json() as Promise<BillingStatus> : { enabled: false })
      .then(status => { if (!controller.signal.aborted) setCurrent({ brand: brandId, status }) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [brandId, revision])
  return { status: current && current.brand === brandId ? current.status : undefined, refresh: () => setRevision(n => n + 1) }
}

export function BillingView({ brandId, status, refresh }: { brandId: string; status?: BillingStatus; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [checkout, setCheckout] = useState<PaddleCheckout | null>(null)
  const [endsAt, setEndsAt] = useState<string>()
  const [cancelled, setCancelled] = useState(false)

  function openPaddle() {
    if (!checkout) return
    const app = window as BillingWindow
    const sdk = app.Paddle
    if (!sdk) {
      setCheckout(null)
      setMessage('Paddle checkout is unavailable. Try again.')
      return
    }
    try {
      app.blancPaddleCompleted = () => {
        setMessage('Checkout complete. Billing will update after Paddle confirms payment.')
        refresh()
        window.setTimeout(refresh, 1500)
      }
      if (!app.blancPaddleInitialized) {
        if (checkout.environment === 'sandbox') sdk.Environment.set('sandbox')
        sdk.Initialize({ token: checkout.clientToken, eventCallback: event => {
          if (event.name === 'checkout.completed') app.blancPaddleCompleted?.()
        } })
        app.blancPaddleInitialized = true
      }
      sdk.Checkout.open({ items: checkout.items, customData: checkout.customData, settings: { displayMode: 'overlay' } })
    } catch {
      setMessage('Paddle checkout could not open. Try again.')
    } finally { setCheckout(null) }
  }

  async function send(payload: object) {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/billing', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, ...payload }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Billing could not be updated.')
      if (result.url) window.location.assign(result.url)
      else if (result.provider === 'paddle') setCheckout(result as PaddleCheckout)
      else if (result.canceled) {
        setCancelled(true)
        setEndsAt(result.endsAt)
        setMessage(result.endsAt ? 'Your plan ends on ' + date(result.endsAt) + '.' : 'Your provider will confirm the end date.')
        refresh()
      } else {
        setMessage(result.message || 'GSTIN saved.')
        refresh()
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Billing could not be updated.')
    } finally { setBusy(false) }
  }

  function saveTax(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void send({ action: 'gstin', gstin: new FormData(event.currentTarget).get('gstin') })
  }

  return <section className="mx-auto max-w-5xl space-y-5 p-6 text-sm">
    {checkout && <Script id="paddle-billing" src="https://cdn.paddle.com/paddle/v2/paddle.js" onReady={openPaddle}
      onError={() => { setCheckout(null); setMessage('Paddle checkout is unavailable. Try again.') }} />}
    <h1 className="text-xl font-semibold">Billing</h1>
    {!status ? <p>Loading billing…</p> : !status.enabled ? <p>Billing is unavailable.</p> : <>
      <div className={border}>
        <h2 className="text-base font-semibold">{status.plan?.name}</h2>
        <p className="capitalize">{status.access === 'read_only' ? 'Read-only' : status.access === 'grace' ? 'Grace period' : status.status?.replaceAll('_', ' ')}</p>
        <p>{status.reason}</p>
        {(endsAt || status.endsAt) && <p>{cancelled || status.subscription?.cancelPending ? 'Access ends ' : 'Current period ends '}{date(endsAt || status.endsAt)}</p>}
        {status.canManage && status.subscription && <div className="mt-3 flex flex-wrap gap-2">
          <button className={button} type="button" disabled={busy} onClick={() => void send({ action: 'payment' })}>Update payment method</button>
          {!cancelled && !status.subscription.cancelPending && status.status !== 'canceled' && <button className={button} type="button" disabled={busy}
            onClick={() => { if (window.confirm('Cancel your plan at the end of the current billing period?')) void send({ action: 'cancel' }) }}>Cancel plan</button>}
        </div>}
      </div>
      {message && <p role="status">{message}</p>}
      {status.canManage ? <>
        <form className={border + ' flex flex-wrap items-end gap-3'} onSubmit={saveTax} key={status.gstin || ''}>
          <label className="grid gap-1">GSTIN (optional)
            <input className={button} name="gstin" maxLength={15} defaultValue={status.gstin ?? ''} />
          </label>
          <button className={button} disabled={busy}>Save GSTIN</button>
        </form>
        <div className="grid gap-3 md:grid-cols-3">
          {status.plans?.map(plan => <div className={border + ' space-y-3'} key={plan.id}>
            <h2 className="text-base font-semibold">{plan.name}</h2>
            <p>{plan.price}</p>
            <ul className="space-y-1">
              <li>{plan.limits.brands} brands</li><li>{plan.limits.channels} connected channels</li>
              <li>€{plan.limits.monthlyAiBudgetEur} monthly AI budget</li><li>{plan.limits.reelsPerMonth} Reels per month</li>
              <li>{plan.limits.seats} team seats</li>
              <li>Inbox auto-send {plan.limits.inboxAutoSend ? 'included' : 'unavailable'}</li>
              <li>Boosts {plan.limits.boosts ? 'included' : 'unavailable'}</li>
            </ul>
            {!!plan.choices.length && <div className="grid gap-2">{plan.choices.map(({ currency, interval, provider }) =>
              <button key={currency + interval + provider} className={button} type="button" disabled={busy || !!checkout}
                onClick={() => {
                  if (status.subscription && status.status !== 'canceled' && !window.confirm('Change your subscription to ' + plan.name + '?')) return
                  void send({ action: 'checkout', planId: plan.id, currency, interval, provider })
                }}>Choose plan · {currency}/{interval} · {provider === 'paddle' ? 'Paddle' : 'Razorpay'}</button>)}</div>}
          </div>)}
        </div>
      </> : <p>Ask a workspace admin to manage billing.</p>}
    </>}
  </section>
}
