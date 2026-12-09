'use client'

import React, { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '@/components/site/chrome'
import { OfferImportPanel, type OfferImportMethod } from '@/components/offers/OfferImportPanel'
import type { CalendarPost } from '@/stores/brand'
import { useBrandStore } from '@/stores/brand'
import { type Offer, type OfferPhoto } from '@/lib/offers/catalog'
import '@/components/onboarding/onboarding.css'

// Owner-facing words for offer focus; the stored values stay hero / push / normal / rest.
const FOCUS_LABEL: Record<Offer['focus'], string> = { hero: 'Hero', push: 'Push for set dates', normal: 'Regular', rest: 'Resting' }

type Catalog = {
  offers: Offer[]
  website?: string
  shop?: string
  shopifyEnabled?: boolean
  instagram?: boolean
  focusGuess?: boolean
  websiteReviews?: Offer[]
}

const emptySubscribe = () => () => {}

async function responseData<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error((data as { error?: string }).error || 'This request could not finish. Try again.')
  return data as T
}

export default function OffersPage() {
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const activeBrand = useBrandStore((state) => state.activeBrandId)
  const urlBrandId = mounted ? new URLSearchParams(window.location.search).get('brandId') : null
  const resolvedBrandId = urlBrandId || activeBrand

  if (!mounted) {
    return <div className="site ob-shell" />
  }

  if (!resolvedBrandId) {
    return (
      <div className="site ob-shell">
        <header className="ob-header">
          <div className="ob-header-inner">
            <Link href="/dashboard" aria-label="Back to your brands">
              <Logo width={112} />
            </Link>
          </div>
        </header>
        <main className="ob-main">
          <div className="ob-section space-y-3">
            <h1 className="ob-subhead">Choose a brand to add offers.</h1>
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              Pick a brand from your dashboard first, then open Offers anytime.
            </p>
            <div>
              <Link href="/dashboard" className="s-btn ob-btn-sm">
                Go to your brands
              </Link>
            </div>
          </div>
        </main>
      </div>
    )
  }

  return <OfferWorkspace key={resolvedBrandId} brandId={resolvedBrandId} />
}

function OfferWorkspace({ brandId }: { brandId: string }) {
  const [catalog, setCatalog] = useState<Catalog>({ offers: [] })
  const [cards, setCards] = useState<Offer[]>([])
  const [posts, setPosts] = useState<CalendarPost[]>([])
  const [initialMethod, setInitialMethod] = useState<OfferImportMethod>('website')
  const [websiteSource, setWebsiteSource] = useState<string>()
  const [onboarding, setOnboarding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [initial, setInitial] = useState(false)
  const [requestId, setRequestId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams(window.location.search)
    void fetch(`/api/offers?brandId=${encodeURIComponent(brandId)}`, { signal: controller.signal })
      .then(responseData<Catalog>)
      .then((data) => {
        setCatalog(data)
        const shop = query.get('shopify')
        setOnboarding(query.get('onboarding') === '1')
        if (shop === 'connected') {
          setInitialMethod('shopify')
          setNotice('Shopify connected. Read the store to review its offers.')
        }
        if (shop === 'error') {
          setError('Shopify could not connect. Try again or choose another import.')
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setOnboarding(query.get('onboarding') === '1')
        const localOffers = useBrandStore.getState().brands[brandId]?.brandInfo?.offers
        const localSite = useBrandStore.getState().brands[brandId]?.brandInfo?.website
        if (localOffers) {
          setCatalog((prev) => ({ ...prev, offers: localOffers, website: localSite || prev.website }))
        }
        setError(err instanceof Error ? err.message : 'Could not load your offers.')
      })
    return () => controller.abort()
  }, [brandId])

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('offerId')
    if (id && catalog.offers.some((offer) => offer.id === id)) {
      document.getElementById('offer-' + id)?.scrollIntoView({ block: 'center' })
    }
  }, [catalog.offers])

  const send = async <T,>(body: Record<string, unknown>) =>
    responseData<T>(
      await fetch('/api/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, brandId }),
      })
    )

  const importMethods: OfferImportMethod[] = [
    'website',
    'photos',
    'menu',
    'sheet',
    'manual',
    ...(catalog.shopifyEnabled ? (['shopify'] as const) : []),
  ]

  function handleImported(imported: Offer[], meta: { website?: string }) {
    setError('')
    setNotice('')
    setWebsiteSource(meta.website)
    setInitial(true)
    setRequestId(crypto.randomUUID())
    setCards(
      imported.map((offer) => ({
        ...offer,
        ...catalog.offers.find((old) => old.id === offer.id && old.confirmedAt),
      }))
    )
    setPosts([])
  }

  async function save(guess = false) {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const ranked = cards
        .filter((offer) => !offer.removedAt && offer.focus !== 'rest' && offer.stock !== 'out')
        .sort((a, b) => b.photos.length - a.photos.length)
      const heroes = new Set(
        ranked
          .slice(
            0,
            Math.max(
              0,
              3 -
                catalog.offers.filter(
                  (offer) => offer.focus === 'hero' && !cards.some((card) => card.id === offer.id)
                ).length
            )
          )
          .map((offer) => offer.id)
      )
      const offers = guess
        ? cards.map((offer) => ({ ...offer, focus: heroes.has(offer.id) ? ('hero' as const) : offer.focus }))
        : cards
      if (
        initial &&
        offers.some(
          (offer) =>
            !offer.price?.trim() && !offer.priceOnRequest && !offer.variants.some((variant) => variant.price)
        )
      ) {
        throw new Error('Enter a price or choose price on request for each offer you keep.')
      }
      const result = await send<{ offers: Offer[]; posts: CalendarPost[] }>({
        method: 'confirm',
        offers,
        requestId,
        initial,
        website: websiteSource,
        guess: initial ? guess : undefined,
      })
      const ids = new Set(result.offers.map((offer) => offer.id))
      setCatalog((current) => ({
        ...current,
        websiteReviews: current.websiteReviews?.filter((offer) => !ids.has(offer.id)),
        focusGuess: initial ? guess : current.focusGuess,
        offers: [...current.offers.filter((offer) => !ids.has(offer.id)), ...result.offers],
      }))
      useBrandStore.setState((state) => {
        const doc = state.brands[brandId]
        if (!doc?.brandInfo) return state
        const postIds = new Set(result.posts.map((post) => post.id))
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...doc,
              brandInfo: {
                ...doc.brandInfo,
                offers: [
                  ...(doc.brandInfo.offers || catalog.offers).filter((offer) => !ids.has(offer.id)),
                  ...result.offers,
                ],
              },
              calendar: [...(doc.calendar || []).filter((post) => !postIds.has(post.id)), ...result.posts],
            },
          },
        }
      })
      setPosts(result.posts)
      setCards([])
      setNotice(
        initial && result.posts.length < 3
          ? 'Cards saved. BLANC made drafts for the eligible offers and open calendar dates it found.'
          : 'Offer cards saved.'
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The cards could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const activeCatalogOffers = catalog.offers.filter((offer) => !offer.removedAt)

  return (
    <div className="site ob-shell" data-testid="offers-page">
      <header className="ob-header">
        <div className="ob-header-inner">
          <Link href={`/studio?brandId=${encodeURIComponent(brandId)}`} aria-label="Back to Studio">
            <Logo width={112} />
          </Link>
          {onboarding ? (
            <Link
              className="s-btn-line ob-btn-sm"
              href={`/studio?kickoff=fork&brandId=${encodeURIComponent(brandId)}`}
            >
              {activeCatalogOffers.length ? 'Continue setup' : 'Skip for now'}
            </Link>
          ) : (
            <Link
              className="s-btn-line ob-btn-sm"
              href={`/studio?brandId=${encodeURIComponent(brandId)}`}
            >
              <ArrowLeft className="w-4 h-4" /> Back to Studio
            </Link>
          )}
        </div>
      </header>

      <main className="ob-main ob-stack">
        <div className="space-y-3">
          <p className="ob-kicker">Your catalogue</p>
          <h1 className="ob-title">Offers</h1>
          <p className="ob-lead">
            Keep your products, services, prices, and real photos in one place so every post stays true to what you sell.
          </p>
        </div>

        {error && (
          <p role="alert" className="ob-notice-err">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="ob-notice-ok">
            {notice}
          </p>
        )}

        {cards.length ? (
          <section className="space-y-4">
            <div className="space-y-1.5">
              <h2 className="ob-subhead">Confirm your offers</h2>
              <p className="text-sm" style={{ color: 'var(--soft)' }}>
                Which 1 to 3 matter most? Choose Hero. Anything to launch or clear soon? Choose Push and set a window. Anything we should never post? Choose Rest.
              </p>
            </div>
            {cards.map((offer, index) => (
              <OfferEditor
                key={offer.id}
                brandId={brandId}
                offer={offer}
                onChange={(patch) =>
                  setCards((current) =>
                    current.map((item, i) => (i === index ? { ...item, ...patch } : item))
                  )
                }
                onRemove={
                  initial
                    ? () => setCards((current) => current.filter((_, i) => i !== index))
                    : undefined
                }
              />
            ))}
            <div className="flex flex-wrap gap-2.5 pt-2">
              <button type="button" className="s-btn" disabled={busy} onClick={() => void save()}>
                Confirm offers
              </button>
              {initial && !cards.some((card) => card.focus !== 'normal') && (
                <button
                  type="button"
                  className="s-btn-line"
                  disabled={busy}
                  onClick={() => void save(true)}
                >
                  Skip focus and use suggested Heroes
                </button>
              )}
              <button
                type="button"
                className="s-btn-line"
                disabled={busy}
                onClick={() => setCards([])}
              >
                Cancel
              </button>
            </div>
          </section>
        ) : (
          <OfferImportPanel
            brandId={brandId}
            methods={importMethods}
            initialMethod={initialMethod}
            defaultWebsite={catalog.website || ''}
            shop={catalog.shop}
            instagramConnected={Boolean(catalog.instagram)}
            title="Where do you sell today?"
            onImported={handleImported}
          />
        )}

        {!cards.length && Boolean(catalog.websiteReviews?.length) && (
          <section className="ob-section">
            <h2 className="ob-subhead">Website changes to review</h2>
            <div>
              <button
                type="button"
                className="s-btn-line ob-btn-sm"
                onClick={() => {
                  setWebsiteSource(undefined)
                  setCards(catalog.websiteReviews || [])
                  setInitial(false)
                  setRequestId(crypto.randomUUID())
                }}
              >
                Review {catalog.websiteReviews?.length} changed offers
              </button>
            </div>
          </section>
        )}

        {!!posts.length && (
          <section className="ob-section">
            <h2 className="ob-subhead">Your first drafts</h2>
            <div>
              {posts.map((post, idx) => (
                <article
                  key={post.id}
                  className="space-y-1 py-3"
                  style={idx > 0 ? { borderTop: '1px solid var(--line)' } : undefined}
                >
                  <h3 className="font-semibold text-base">{post.topic}</h3>
                  <p className="whitespace-pre-line text-sm" style={{ color: 'var(--soft)' }}>
                    {post.outerCaption}
                  </p>
                </article>
              ))}
            </div>
            <div>
              <Link className="s-btn ob-btn-sm" href={`/studio?brandId=${encodeURIComponent(brandId)}`}>
                Open drafts in Studio
              </Link>
            </div>
          </section>
        )}

        {!cards.length && !!activeCatalogOffers.length && (
          <section className="ob-section" data-testid="offers-catalog-list">
            <h2 className="ob-subhead">Your catalogue</h2>
            {catalog.focusGuess && (
              <p className="text-sm" style={{ color: 'var(--soft)' }}>
                Suggested Heroes are a guess based on the number of photos. You can change them.
              </p>
            )}
            <div>
              {activeCatalogOffers.map((offer, idx) => (
                <div
                  key={offer.id}
                  id={'offer-' + offer.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                  style={idx > 0 ? { borderTop: '1px solid var(--line)' } : undefined}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-base">{offer.name}</p>
                    <p className="text-sm" style={{ color: 'var(--soft)' }}>
                      {offer.confirmedAt ? FOCUS_LABEL[offer.focus] : 'Needs confirmation'} &middot;{' '}
                      {offer.priceOnRequest ? 'Price on request' : offer.price || 'No price yet'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="s-btn-line ob-btn-sm"
                    onClick={() => {
                      setWebsiteSource(undefined)
                      setCards([offer])
                      setInitial(false)
                      setRequestId(crypto.randomUUID())
                      setError('')
                    }}
                  >
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

function OfferEditor({
  brandId,
  offer,
  onChange,
  onRemove,
}: {
  brandId: string
  offer: Offer
  onChange: (patch: Partial<Offer>) => void
  onRemove?: () => void
}) {
  const [detailing, setDetailing] = useState(false)
  const [detailError, setDetailError] = useState('')

  async function readDetails() {
    setDetailing(true)
    setDetailError('')
    try {
      const result = await responseData<{ details: Offer['detailList'] }>(
        await fetch('/api/offers/scenes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ brandId, offerId: offer.id, action: 'details' }),
        })
      )
      onChange({ detailList: result.details, detailListConfirmed: false })
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'The details could not be read.')
    } finally {
      setDetailing(false)
    }
  }

  function photoChange(id: string, patch: Partial<OfferPhoto>) {
    onChange({
      photos: offer.photos.map((photo) => (photo.id === id ? { ...photo, ...patch } : photo)),
    })
  }

  const textField = (
    title: string,
    key: 'description' | 'timing' | 'duration' | 'link' | 'bookingLink' | 'leadTime'
  ) => (
    <label className="ob-field">
      <span className="ob-label">{title}</span>
      <input
        className="ob-input"
        value={offer[key] || ''}
        onChange={(event) => onChange({ [key]: event.target.value || undefined })}
      />
    </label>
  )

  return (
    <article className="ob-section">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="ob-field">
          <span className="ob-label">Name</span>
          <input
            required
            className="ob-input"
            value={offer.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </label>

        <label className="ob-field">
          <span className="ob-label">Type</span>
          <select
            className="ob-input"
            value={offer.type}
            onChange={(event) => onChange({ type: event.target.value as Offer['type'] })}
          >
            {['product', 'service', 'bundle', 'event'].map((type) => (
              <option key={type} value={type}>
                {type[0].toUpperCase() + type.slice(1)}
              </option>
            ))}
          </select>
        </label>

        <label className="ob-field">
          <span className="ob-label">Price</span>
          <input
            className="ob-input"
            disabled={offer.priceOnRequest}
            value={offer.price || ''}
            onChange={(event) =>
              onChange({ price: event.target.value || undefined, priceSource: 'owner' })
            }
          />
        </label>

        <div className="flex items-end pb-3">
          <label className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={offer.priceOnRequest}
              onChange={(event) =>
                onChange({
                  priceOnRequest: event.target.checked,
                  price: event.target.checked ? undefined : offer.price,
                  priceSource: 'owner',
                })
              }
              className="w-4 h-4 accent-[#2a3bff]"
            />
            <span>Price on request</span>
          </label>
        </div>

        <label className="ob-field">
          <span className="ob-label">Focus</span>
          <select
            className="ob-input"
            value={offer.focus}
            onChange={(event) => onChange({ focus: event.target.value as Offer['focus'] })}
          >
            {['hero', 'push', 'normal', 'rest'].map((type) => (
              <option key={type} value={type}>
                {FOCUS_LABEL[type as Offer['focus']]}
              </option>
            ))}
          </select>
        </label>

        <label className="ob-field">
          <span className="ob-label">Stock</span>
          <select
            className="ob-input"
            value={offer.stock}
            onChange={(event) =>
              onChange({
                stock: event.target.value as Offer['stock'],
                stockSource: 'owner',
                stockCheckedAt: new Date().toISOString(),
              })
            }
          >
            {['unknown', 'in', 'low', 'out', 'made_to_order', 'one_of_a_kind'].map((type) => (
              <option key={type} value={type}>
                {type.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>

        <label className="ob-field">
          <span className="ob-label">Window starts</span>
          <input
            className="ob-input"
            type="date"
            value={offer.window?.start || ''}
            onChange={(event) =>
              onChange({ window: { ...offer.window, start: event.target.value || undefined } })
            }
          />
        </label>

        <label className="ob-field">
          <span className="ob-label">Window ends</span>
          <input
            className="ob-input"
            type="date"
            value={offer.window?.end || ''}
            onChange={(event) =>
              onChange({ window: { ...offer.window, end: event.target.value || undefined } })
            }
          />
        </label>

        <label className="ob-field">
          <span className="ob-label">Margin band (optional)</span>
          <select
            className="ob-input"
            value={offer.marginBand || ''}
            onChange={(event) =>
              onChange({ marginBand: (event.target.value || undefined) as Offer['marginBand'] })
            }
          >
            <option value="">Unset</option>
            <option value="high">high</option>
            <option value="normal">normal</option>
            <option value="low">low</option>
          </select>
        </label>

        {textField('Listing link', 'link')}
        {textField('Description', 'description')}

        <div className="space-y-2.5 sm:col-span-2 pt-1">
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={offer.noTracking === true}
              onChange={(event) =>
                onChange({
                  noTracking: event.target.checked,
                  ...(event.target.checked ? { allowClickTracking: false } : {}),
                })
              }
              className="w-4 h-4 accent-[#2a3bff]"
            />
            <span>No tracking on this offer&apos;s links</span>
          </label>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={offer.allowClickTracking === true}
              disabled={offer.noTracking}
              onChange={(event) => onChange({ allowClickTracking: event.target.checked })}
              className="w-4 h-4 accent-[#2a3bff]"
            />
            <span>Allow first-party click counting</span>
          </label>
        </div>

        {offer.stock === 'made_to_order' && textField('Lead time', 'leadTime')}

        {['service', 'event'].includes(offer.type) && (
          <>
            {textField('Timing', 'timing')}
            {textField('Duration', 'duration')}
            {textField('Booking link', 'bookingLink')}
            <label className="ob-field">
              <span className="ob-label">What&apos;s included</span>
              <input
                className="ob-input"
                value={offer.included.join(', ')}
                onChange={(event) => onChange({ included: event.target.value.split(',') })}
              />
            </label>
          </>
        )}

        <label className="ob-field">
          <span className="ob-label">Claims allowed</span>
          <textarea
            className="ob-textarea"
            rows={3}
            value={offer.claimsAllowed.join('\n')}
            onChange={(event) => onChange({ claimsAllowed: event.target.value.split('\n') })}
          />
        </label>

        <label className="ob-field">
          <span className="ob-label">Claims banned</span>
          <textarea
            className="ob-textarea"
            rows={3}
            value={offer.claimsBanned.join('\n')}
            onChange={(event) => onChange({ claimsBanned: event.target.value.split('\n') })}
          />
        </label>
      </div>

      {!!offer.variants.length && (
        <details className="rounded-2xl p-4" style={{ backgroundColor: 'var(--paper)', border: '1px solid var(--line)' }}>
          <summary className="text-sm font-medium cursor-pointer">Variants ({offer.variants.length})</summary>
          <div className="space-y-1 pt-2">
            {offer.variants.map((variant) => (
              <div className="text-sm" style={{ color: 'var(--soft)' }} key={variant.id}>
                {variant.name} &middot; {variant.price || 'No price'} &middot; {variant.stock}
              </div>
            ))}
          </div>
        </details>
      )}

      {!!offer.photos.length && (
        <div className="grid gap-3 sm:grid-cols-2">
          {offer.photos.map((photo) => (
            <div
              className="space-y-2 rounded-2xl p-4 text-sm"
              style={{ backgroundColor: 'var(--paper)', border: '1px solid var(--line)' }}
              key={photo.id}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- Merchant media can use any store CDN. */}
              <img
                src={photo.url}
                alt={`${offer.name} ${photo.role}`}
                loading="lazy"
                className="h-28 w-full object-contain rounded-xl bg-white p-2"
              />
              <p className="text-xs" style={{ color: 'var(--soft)' }}>
                {photo.grade.replaceAll('_', ' ')}
                {photo.reshootTip && ` \u00b7 ${photo.reshootTip}`}
              </p>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={photo.ownPhoto}
                  onChange={(event) => photoChange(photo.id, { ownPhoto: event.target.checked })}
                  className="w-4 h-4 accent-[#2a3bff]"
                />
                <span>This is my own photo</span>
              </label>
              {!photo.ownPhoto && (
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(photo.rightsConfirmed)}
                    onChange={(event) =>
                      photoChange(photo.id, { rightsConfirmed: event.target.checked })
                    }
                    className="w-4 h-4 accent-[#2a3bff]"
                  />
                  <span>I have permission to use this photo</span>
                </label>
              )}
              {offer.type === 'service' && (
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(photo.beforeAfter)}
                    onChange={(event) =>
                      photoChange(photo.id, { beforeAfter: event.target.checked, consent: false })
                    }
                    className="w-4 h-4 accent-[#2a3bff]"
                  />
                  <span>Before-and-after photo</span>
                </label>
              )}
              {photo.beforeAfter && (
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(photo.consent)}
                    onChange={(event) => photoChange(photo.id, { consent: event.target.checked })}
                    className="w-4 h-4 accent-[#2a3bff]"
                  />
                  <span>The client consented to publication</span>
                </label>
              )}
            </div>
          ))}
        </div>
      )}

      {offer.confirmedAt && offer.photos.some((photo) => photo.ownPhoto && photo.grade !== 'not_usable') && (
        <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
          <h3 className="font-semibold text-base">Details for AI scenes</h3>
          {!offer.detailListConfirmed && !offer.detailList.length && (
            <button
              type="button"
              className="s-btn-line ob-btn-sm"
              disabled={detailing}
              onClick={() => void readDetails()}
            >
              {detailing ? 'Reading photos...' : 'Read product details'}
            </button>
          )}
          {detailError && (
            <p role="alert" className="ob-notice-err">
              {detailError}
            </p>
          )}
          {offer.detailList.map((detail, index) => (
            <label className="ob-field" key={index}>
              <span className="ob-label">
                {detail.feature}
                {detail.exact ? ' (exact text)' : ''}
              </span>
              <input
                className="ob-input"
                value={detail.value}
                onChange={(event) =>
                  onChange({
                    detailListConfirmed: false,
                    detailList: offer.detailList.map((item, i) =>
                      i === index ? { ...item, value: event.target.value } : item
                    ),
                  })
                }
              />
            </label>
          ))}
          {!!offer.detailList.length && (
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={offer.detailListConfirmed}
                onChange={(event) => onChange({ detailListConfirmed: event.target.checked })}
                className="w-4 h-4 accent-[#2a3bff]"
              />
              <span>I confirm these details against my real photos</span>
            </label>
          )}
        </div>
      )}

      {onRemove && (
        <div>
          <button type="button" className="ob-link-btn" onClick={onRemove}>
            Skip this offer
          </button>
        </div>
      )}
    </article>
  )
}
