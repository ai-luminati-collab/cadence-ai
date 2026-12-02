'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { CalendarPost } from '@/stores/brand'
import { useBrandStore } from '@/stores/brand'
import { newOffer, type Offer, type OfferPhoto } from '@/lib/offers/catalog'

const methods = [['website', 'Website'], ['photos', 'Photos'], ['menu', 'Menu or price list'], ['sheet', 'Spreadsheet'], ['manual', 'Manual entry']] as const
type Method = typeof methods[number][0] | 'shopify'
const field = 'w-full rounded border border-[var(--studio-border)] bg-transparent px-3 py-2 text-sm'
const button = 'rounded border border-[var(--studio-border)] px-3 py-2 text-sm disabled:opacity-50'
const primary = 'rounded bg-[var(--studio-ink)] px-4 py-2 text-sm text-[var(--studio-bg)] disabled:opacity-50'
const panel = 'space-y-4 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5'
const label = 'block space-y-1 text-sm'

type Catalog = { offers: Offer[]; website?: string; shop?: string; shopifyEnabled?: boolean; instagram?: boolean; focusGuess?: boolean; websiteReviews?: Offer[] }

async function responseData<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'This request could not finish. Try again.')
  return data as T
}

export default function OffersPage() {
  const activeBrand = useBrandStore(state => state.activeBrandId)
  return activeBrand ? <OfferWorkspace key={activeBrand} brandId={activeBrand} /> : <p className="p-8">Choose a brand to add offers.</p>
}

function OfferWorkspace({ brandId }: { brandId: string }) {
  const [catalog, setCatalog] = useState<Catalog>({ offers: [] })
  const [cards, setCards] = useState<Offer[]>([])
  const [posts, setPosts] = useState<CalendarPost[]>([])
  const [method, setMethod] = useState<Method>('website')
  const [source, setSource] = useState('')
  const [websiteSource, setWebsiteSource] = useState<string>()
  const [onboarding, setOnboarding] = useState(false)
  const [ownsDomain, setOwnsDomain] = useState(false)
  const [ownPhotos, setOwnPhotos] = useState(true)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [initial, setInitial] = useState(false)
  const [requestId, setRequestId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams(location.search)
    void fetch(`/api/offers?brandId=${encodeURIComponent(brandId)}`, { signal: controller.signal }).then(responseData<Catalog>).then(data => {
      setCatalog(data)
      setSource(data.website || '')
      const shop = query.get('shopify')
      setOnboarding(query.get('onboarding') === '1')
      if (shop === 'connected') { setMethod('shopify'); setNotice('Shopify connected. Read the store to review its offers.') }
      if (shop === 'error') setError('Shopify could not connect. Try again or choose another import.')
    }).catch(err => {
      if (controller.signal.aborted) return
      setOnboarding(query.get('onboarding') === '1')
      setError(err.message)
    })
    return () => controller.abort()
  }, [brandId])

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('offerId')
    if (id && catalog.offers.some(offer => offer.id === id)) document.getElementById('offer-' + id)?.scrollIntoView({ block: 'center' })
  }, [catalog.offers])

  const send = async <T,>(body: Record<string, unknown> | FormData) => responseData<T>(await fetch('/api/offers', body instanceof FormData
    ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, brandId }) }))

  function chooseMethod(next: Method) {
    setMethod(next)
    setSource(next === 'website' ? catalog.website || '' : '')
    setFiles([])
    setError('')
  }

  async function read(importMethod: Method | 'instagram') {
    setError(''); setNotice(''); setBusy(true)
    try {
      let result: { offers: Offer[]; website?: string }
      if (importMethod === 'manual') result = { offers: [newOffer(`manual:${crypto.randomUUID()}`, '')] }
      else if (importMethod === 'photos') {
        if (!files.length || files.length > 12) throw new Error('Choose one to 12 images at a time.')
        const photos = await Promise.all(files.map(async file => {
          const form = new FormData()
          form.set('brandId', brandId)
          form.set('file', file)
          const { url } = await responseData<{ url: string }>(await fetch('/api/media/upload', { method: 'POST', body: form }))
          return { url, own: ownPhotos }
        }))
        result = await send({ method: 'photos', photos })
      } else if (importMethod === 'menu') {
        if (!files[0]) throw new Error('Choose a menu document.')
        const form = new FormData()
        form.set('brandId', brandId)
        form.set('file', files[0])
        result = await send(form)
      } else if (importMethod === 'shopify' && !catalog.shop) {
        location.href = `/api/offers/shopify?${new URLSearchParams({ brandId, shop: source.trim().toLowerCase() })}`
        return
      } else result = await send({ method: importMethod, url: source, text: source, ownsDomain })
      setWebsiteSource(result.website)
      setInitial(true)
      setRequestId(crypto.randomUUID())
      setCards(result.offers.map(offer => ({ ...offer, ...catalog.offers.find(old => old.id === offer.id && old.confirmedAt) })))
      setPosts([])
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not read this source.') }
    finally { setBusy(false) }
  }

  async function save(guess = false) {
    setError(''); setNotice(''); setBusy(true)
    try {
      const ranked = cards.filter(offer => !offer.removedAt && offer.focus !== 'rest' && offer.stock !== 'out').sort((a, b) => b.photos.length - a.photos.length)
      const heroes = new Set(ranked.slice(0, Math.max(0, 3 - catalog.offers.filter(offer => offer.focus === 'hero' && !cards.some(card => card.id === offer.id)).length)).map(offer => offer.id))
      const offers = guess ? cards.map(offer => ({ ...offer, focus: heroes.has(offer.id) ? 'hero' as const : offer.focus })) : cards
      if (initial && offers.some(offer => !offer.price?.trim() && !offer.priceOnRequest && !offer.variants.some(variant => variant.price))) {
        throw new Error('Enter a price or choose price on request for each offer you keep.')
      }
      const result = await send<{ offers: Offer[]; posts: CalendarPost[] }>({ method: 'confirm', offers, requestId, initial, website: websiteSource, guess: initial ? guess : undefined })
      const ids = new Set(result.offers.map(offer => offer.id))
      setCatalog(current => ({ ...current, websiteReviews: current.websiteReviews?.filter(offer => !ids.has(offer.id)), focusGuess: initial ? guess : current.focusGuess, offers: [...current.offers.filter(offer => !ids.has(offer.id)), ...result.offers] }))
      useBrandStore.setState(state => {
        const doc = state.brands[brandId]
        if (!doc?.brandInfo) return state
        const posts = new Set(result.posts.map(post => post.id))
        return { brands: { ...state.brands, [brandId]: { ...doc, brandInfo: { ...doc.brandInfo, offers: [...(doc.brandInfo.offers || catalog.offers).filter(offer => !ids.has(offer.id)), ...result.offers] },
          calendar: [...(doc.calendar || []).filter(post => !posts.has(post.id)), ...result.posts] } } }
      })
      setPosts(result.posts)
      setCards([])
      setNotice(initial && result.posts.length < 3 ? 'Cards saved. BLANC made drafts for the eligible offers and open calendar dates it found.' : 'Offer cards saved.')
    } catch (err) { setError(err instanceof Error ? err.message : 'The cards could not be saved.') }
    finally { setBusy(false) }
  }

  return <main className="mx-auto max-w-4xl space-y-6 p-5 sm:p-10" style={{ color: 'var(--studio-ink)' }}>
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-3xl font-semibold">Offers</h1>
      {onboarding && <Link className="text-sm underline" href={`/studio?kickoff=fork&brandId=${encodeURIComponent(brandId)}`}>{catalog.offers.length ? 'Continue setup' : 'Skip for now'}</Link>}
    </header>
    {error && <p role="alert" className="rounded border border-red-400 px-4 py-3">{error}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {cards.length ? <section className="space-y-4">
      <h2 className="text-xl font-semibold">Confirm your offers</h2>
      <p className="text-sm">Which 1–3 matter most? Choose Hero. Anything to launch or clear soon? Choose Push and set a window. Anything we should never post? Choose Rest.</p>
      {cards.map((offer, index) => <OfferEditor key={offer.id} brandId={brandId} offer={offer} onChange={patch => setCards(current => current.map((item, i) => i === index ? { ...item, ...patch } : item))}
        onRemove={initial ? () => setCards(current => current.filter((_, i) => i !== index)) : undefined} />)}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy} onClick={() => void save()}>Confirm offers</button>
        {initial && !cards.some(card => card.focus !== 'normal') && <button className={button} disabled={busy} onClick={() => void save(true)}>Skip focus and use suggested Heroes</button>}
        <button className={button} disabled={busy} onClick={() => setCards([])}>Cancel</button>
      </div>
    </section> : <section className={panel}>
      <h2 className="text-xl font-semibold">Where do you sell today?</h2>
      <div className="flex flex-wrap gap-2">{[...methods, ...(catalog.shopifyEnabled ? [['shopify', 'Shopify']] as const : [])].map(([key, title]) =>
        <button className={method === key ? primary : button} aria-pressed={method === key} disabled={busy} key={key} onClick={() => chooseMethod(key)}>{title}</button>)}</div>
      {method === 'website' && <div className="space-y-2"><label className={label}>Your store URL<input className={field} value={source} onChange={event => setSource(event.target.value)} placeholder="https://your-store.com" /></label>
        <label className={label}><input type="checkbox" checked={ownsDomain} onChange={event => setOwnsDomain(event.target.checked)} /> This is my brand’s website</label></div>}
      {method === 'shopify' && (catalog.shop ? <p className="text-sm">Connected to {catalog.shop}</p> : <label className={label}>Shopify domain<input className={field} value={source} onChange={event => setSource(event.target.value)} placeholder="store.myshopify.com" /></label>)}
      {method === 'sheet' && <label className={label}>Paste name, price, link and stock columns<textarea className={field} rows={5} value={source} onChange={event => setSource(event.target.value)} /></label>}
      {(method === 'photos' || method === 'menu') && <label className={label}>{method === 'photos' ? 'Product photos' : 'Menu photo or PDF'}<input className={field} type="file" multiple={method === 'photos'} accept={`image/jpeg,image/png,image/webp${method === 'menu' ? ',application/pdf' : ''}`} onChange={event => setFiles(Array.from(event.target.files || []))} /></label>}
      {method === 'photos' && <label className={label}><input type="checkbox" checked={ownPhotos} onChange={event => setOwnPhotos(event.target.checked)} /> These are my own photos</label>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || method === 'website' && (!ownsDomain || !source.trim())} onClick={() => void read(method)}>{busy ? 'Working…' : method === 'manual' ? 'Add an offer' : method === 'shopify' && !catalog.shop ? 'Connect Shopify' : 'Read offers'}</button>
        {method === 'photos' && catalog.instagram && <button className={button} disabled={busy} onClick={() => void read('instagram')}>Import our Instagram images</button>}
      </div>
    </section>}
    {!cards.length && Boolean(catalog.websiteReviews?.length) && <section className={panel}>
      <h2 className="text-xl font-semibold">Website changes to review</h2>
      <button className={button} onClick={() => { setWebsiteSource(undefined); setCards(catalog.websiteReviews || []); setInitial(false); setRequestId(crypto.randomUUID()) }}>
        Review {catalog.websiteReviews?.length} changed offers
      </button>
    </section>}
    {!!posts.length && <section className={panel}><h2 className="text-xl font-semibold">Your first drafts</h2>
      {posts.map(post => <article key={post.id} className="space-y-1 border-t border-[var(--studio-border)] py-3"><h3 className="font-medium">{post.topic}</h3><p className="whitespace-pre-line text-sm">{post.outerCaption}</p></article>)}
      <Link className="underline" href={`/studio?brandId=${encodeURIComponent(brandId)}`}>Open drafts in Studio</Link>
    </section>}
    {!cards.length && !!catalog.offers.length && <section className={panel}><h2 className="text-xl font-semibold">Your catalog</h2>
      {catalog.focusGuess && <p className="text-sm">Suggested Heroes are a guess based on the number of photos. You can change them.</p>}
      {catalog.offers.filter(offer => !offer.removedAt).map(offer => <div key={offer.id} id={'offer-' + offer.id} className="flex items-center justify-between gap-3 border-t border-[var(--studio-border)] py-2">
        <div><p>{offer.name}</p><p className="text-sm text-[var(--studio-ink-muted)]">{offer.confirmedAt ? offer.focus : 'Needs confirmation'} · {offer.priceOnRequest ? 'Price on request' : offer.price || 'Price missing'}</p></div>
        <button className={button} onClick={() => { setWebsiteSource(undefined); setCards([offer]); setInitial(false); setRequestId(crypto.randomUUID()); setError('') }}>Edit</button>
      </div>)}
    </section>}
  </main>
}

function OfferEditor({ brandId, offer, onChange, onRemove }: { brandId: string; offer: Offer; onChange: (patch: Partial<Offer>) => void; onRemove?: () => void }) {
  const [detailing, setDetailing] = useState(false)
  const [detailError, setDetailError] = useState('')
  async function readDetails() {
    setDetailing(true); setDetailError('')
    try {
      const result = await responseData<{ details: Offer['detailList'] }>(await fetch('/api/offers/scenes', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brandId, offerId: offer.id, action: 'details' }) }))
      onChange({ detailList: result.details, detailListConfirmed: false })
    } catch (err) { setDetailError(err instanceof Error ? err.message : 'The details could not be read.') }
    finally { setDetailing(false) }
  }
  function photoChange(id: string, patch: Partial<OfferPhoto>) {
    onChange({ photos: offer.photos.map(photo => photo.id === id ? { ...photo, ...patch } : photo) })
  }
  const textField = (title: string, key: 'description' | 'timing' | 'duration' | 'link' | 'bookingLink' | 'leadTime') => <label className={label}>{title}<input className={field} value={offer[key] || ''} onChange={event => onChange({ [key]: event.target.value || undefined })} /></label>
  return <article className={panel}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={label}>Name<input required className={field} value={offer.name} onChange={event => onChange({ name: event.target.value })} /></label>
      <label className={label}>Type<select className={field} value={offer.type} onChange={event => onChange({ type: event.target.value as Offer['type'] })}>{['product', 'service', 'bundle', 'event'].map(type => <option key={type}>{type}</option>)}</select></label>
      <label className={label}>Price<input className={field} disabled={offer.priceOnRequest} value={offer.price || ''} onChange={event => onChange({ price: event.target.value || undefined, priceSource: 'owner' })} /></label>
      <label className={label}><input type="checkbox" checked={offer.priceOnRequest} onChange={event => onChange({ priceOnRequest: event.target.checked, price: event.target.checked ? undefined : offer.price, priceSource: 'owner' })} /> Price on request</label>
      <label className={label}>Focus<select className={field} value={offer.focus} onChange={event => onChange({ focus: event.target.value as Offer['focus'] })}>{['hero', 'push', 'normal', 'rest'].map(type => <option key={type}>{type}</option>)}</select></label>
      <label className={label}>Stock<select className={field} value={offer.stock} onChange={event => onChange({ stock: event.target.value as Offer['stock'], stockSource: 'owner', stockCheckedAt: new Date().toISOString() })}>{['unknown', 'in', 'low', 'out', 'made_to_order', 'one_of_a_kind'].map(type => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}</select></label>
      <label className={label}>Window starts<input className={field} type="date" value={offer.window?.start || ''} onChange={event => onChange({ window: { ...offer.window, start: event.target.value || undefined } })} /></label>
      <label className={label}>Window ends<input className={field} type="date" value={offer.window?.end || ''} onChange={event => onChange({ window: { ...offer.window, end: event.target.value || undefined } })} /></label>
      <label className={label}>Margin band (optional)<select className={field} value={offer.marginBand || ''} onChange={event => onChange({ marginBand: (event.target.value || undefined) as Offer['marginBand'] })}>
        <option value="">Unset</option><option>high</option><option>normal</option><option>low</option></select></label>
      {textField('Listing link', 'link')}{textField('Description', 'description')}
      <label className={label}><input type="checkbox" checked={offer.noTracking === true} onChange={event => onChange({
        noTracking: event.target.checked, ...(event.target.checked ? { allowClickTracking: false } : {}),
      })} /> No tracking on this offer’s links</label>
      <label className={label}><input type="checkbox" checked={offer.allowClickTracking === true} disabled={offer.noTracking}
        onChange={event => onChange({ allowClickTracking: event.target.checked })} /> Allow first-party click counting</label>
      {offer.stock === 'made_to_order' && textField('Lead time', 'leadTime')}
      {['service', 'event'].includes(offer.type) && <>{textField('Timing', 'timing')}{textField('Duration', 'duration')}{textField('Booking link', 'bookingLink')}
        <label className={label}>What’s included<input className={field} value={offer.included.join(', ')} onChange={event => onChange({ included: event.target.value.split(',') })} /></label></>}
      <label className={label}>Claims allowed<textarea className={field} value={offer.claimsAllowed.join('\n')} onChange={event => onChange({ claimsAllowed: event.target.value.split('\n') })} /></label>
      <label className={label}>Claims banned<textarea className={field} value={offer.claimsBanned.join('\n')} onChange={event => onChange({ claimsBanned: event.target.value.split('\n') })} /></label>
    </div>
    {!!offer.variants.length && <details><summary>Variants ({offer.variants.length})</summary>{offer.variants.map(variant => <div className="text-sm" key={variant.id}>{variant.name} · {variant.price || 'No price'} · {variant.stock}</div>)}</details>}
    {!!offer.photos.length && <div className="grid gap-3 sm:grid-cols-2">{offer.photos.map(photo => <div className="space-y-1 rounded border border-[var(--studio-border)] p-3 text-sm" key={photo.id}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Merchant media can use any store CDN. */}
      <img src={photo.url} alt={`${offer.name} ${photo.role}`} loading="lazy" className="h-24 w-full object-contain" />
      <p>{photo.grade.replaceAll('_', ' ')}{photo.reshootTip && ` · ${photo.reshootTip}`}</p>
      <label className={label}><input type="checkbox" checked={photo.ownPhoto} onChange={event => photoChange(photo.id, { ownPhoto: event.target.checked })} /> This is my own photo</label>
      {!photo.ownPhoto && <label className={label}><input type="checkbox" checked={Boolean(photo.rightsConfirmed)} onChange={event => photoChange(photo.id, { rightsConfirmed: event.target.checked })} /> I have permission to use this photo</label>}
      {offer.type === 'service' && <label className={label}><input type="checkbox" checked={Boolean(photo.beforeAfter)} onChange={event => photoChange(photo.id, { beforeAfter: event.target.checked, consent: false })} /> Before-and-after photo</label>}
      {photo.beforeAfter && <label className={label}><input type="checkbox" checked={Boolean(photo.consent)} onChange={event => photoChange(photo.id, { consent: event.target.checked })} /> The client consented to publication</label>}
    </div>)}</div>}
    {offer.confirmedAt && offer.photos.some(photo => photo.ownPhoto && photo.grade !== 'not_usable') && <div className="space-y-2">
      <h3 className="font-semibold">Details for AI scenes</h3>
      {!offer.detailListConfirmed && !offer.detailList.length && <button className={button} disabled={detailing} onClick={() => void readDetails()}>{detailing ? 'Reading photos…' : 'Read product details'}</button>}
      {detailError && <p role="alert">{detailError}</p>}
      {offer.detailList.map((detail, index) => <label className={label} key={index}>{detail.feature}{detail.exact ? ' (exact text)' : ''}<input className={field} value={detail.value}
        onChange={event => onChange({ detailListConfirmed: false, detailList: offer.detailList.map((item, i) => i === index ? { ...item, value: event.target.value } : item) })} /></label>)}
      {!!offer.detailList.length && <label className={label}><input type="checkbox" checked={offer.detailListConfirmed} onChange={event => onChange({ detailListConfirmed: event.target.checked })} /> I confirm these details against my real photos</label>}
    </div>}
    {onRemove && <button className="text-sm underline" onClick={onRemove}>Skip this offer</button>}
  </article>
}
