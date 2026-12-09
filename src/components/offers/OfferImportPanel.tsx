'use client'

import React, { useEffect, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { newOffer, type Offer } from '@/lib/offers/catalog'

export type OfferImportMethod = 'website' | 'photos' | 'menu' | 'sheet' | 'manual' | 'shopify'

const METHOD_LABELS: Record<OfferImportMethod, string> = {
  website: 'Website',
  photos: 'Photos',
  menu: 'Menu or price list',
  sheet: 'Spreadsheet',
  manual: 'Manual entry',
  shopify: 'Shopify',
}

async function readJsonResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error((data as { error?: string }).error || 'This request could not finish. Try again.')
  return data as T
}

export interface OfferImportPanelProps {
  brandId: string
  methods: OfferImportMethod[]
  initialMethod?: OfferImportMethod
  defaultWebsite?: string
  shop?: string
  instagramConnected?: boolean
  title?: string
  compact?: boolean
  onImported: (offers: Offer[], meta: { website?: string; method: OfferImportMethod | 'instagram' }) => void
  onClose?: () => void
}

export function OfferImportPanel({
  brandId,
  methods,
  initialMethod,
  defaultWebsite = '',
  shop,
  instagramConnected = false,
  title,
  compact = false,
  onImported,
  onClose,
}: OfferImportPanelProps) {
  const fallbackMethod = initialMethod && methods.includes(initialMethod) ? initialMethod : methods[0] || 'sheet'
  const [method, setMethod] = useState<OfferImportMethod>(fallbackMethod)
  const [source, setSource] = useState(fallbackMethod === 'website' ? defaultWebsite : '')
  const [ownsDomain, setOwnsDomain] = useState(false)
  const [ownPhotos, setOwnPhotos] = useState(true)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (initialMethod && methods.includes(initialMethod)) {
      setMethod(initialMethod)
      setSource(initialMethod === 'website' ? defaultWebsite : '')
    }
  }, [initialMethod, methods, defaultWebsite])

  useEffect(() => {
    if (method === 'website' && !source && defaultWebsite) {
      setSource(defaultWebsite)
    }
  }, [method, source, defaultWebsite])

  const send = async <T,>(body: Record<string, unknown> | FormData) =>
    readJsonResponse<T>(
      await fetch(
        '/api/offers',
        body instanceof FormData
          ? { method: 'POST', body }
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...body, brandId }),
            }
      )
    )

  const chooseMethod = (next: OfferImportMethod) => {
    setMethod(next)
    setSource(next === 'website' ? defaultWebsite : '')
    setFiles([])
    setError('')
  }

  const handleRead = async (importMethod: OfferImportMethod | 'instagram') => {
    setError('')
    setBusy(true)
    try {
      let result: { offers: Offer[]; website?: string }
      if (importMethod === 'manual') {
        result = { offers: [newOffer(`manual:${crypto.randomUUID()}`, '')] }
      } else if (importMethod === 'photos') {
        if (!files.length || files.length > 12) throw new Error('Choose one to 12 images at a time.')
        const photos = await Promise.all(
          files.map(async (file) => {
            const form = new FormData()
            form.set('brandId', brandId)
            form.set('file', file)
            const { url } = await readJsonResponse<{ url: string }>(
              await fetch('/api/media/upload', { method: 'POST', body: form })
            )
            return { url, own: ownPhotos }
          })
        )
        result = await send({ method: 'photos', photos })
      } else if (importMethod === 'menu') {
        if (!files[0]) throw new Error('Choose a menu or price list file.')
        const form = new FormData()
        form.set('brandId', brandId)
        form.set('file', files[0])
        result = await send(form)
      } else if (importMethod === 'shopify' && !shop) {
        const cleanShop = source.trim().toLowerCase()
        if (!cleanShop) throw new Error('Enter your Shopify domain (for example, store.myshopify.com).')
        window.location.href = `/api/offers/shopify?${new URLSearchParams({ brandId, shop: cleanShop })}`
        return
      } else {
        result = await send({ method: importMethod, url: source, text: source, ownsDomain })
      }

      onImported(result.offers, { website: result.website, method: importMethod })
      if (importMethod === 'sheet' || importMethod === 'menu') {
        setSource('')
        setFiles([])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read this source.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={compact ? 'rounded-2xl p-4 sm:p-5 space-y-4' : 'ob-section'}
      style={compact ? { backgroundColor: 'var(--paper)', border: '1px solid var(--line)' } : undefined}
      data-testid="offer-import-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {title && <h2 className={compact ? 'text-base font-semibold' : 'ob-subhead'}>{title}</h2>}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import panel"
            className="ob-icon-remove ml-auto"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="ob-notice-err">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Import method">
        {methods.map((key) => (
          <button
            key={key}
            type="button"
            className={method === key ? 'ob-pill ob-pill-active' : 'ob-pill'}
            aria-pressed={method === key}
            disabled={busy}
            onClick={() => chooseMethod(key)}
          >
            {METHOD_LABELS[key]}
          </button>
        ))}
      </div>

      {method === 'website' && (
        <div className="space-y-3">
          <div className="ob-field">
            <label className="ob-label">Your store URL</label>
            <input
              type="text"
              inputMode="url"
              className="ob-input"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="https://your-store.com"
            />
          </div>
          <label className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={ownsDomain}
              onChange={(event) => setOwnsDomain(event.target.checked)}
              className="w-4 h-4 accent-[#2a3bff]"
            />
            <span>This is my brand&apos;s website</span>
          </label>
        </div>
      )}

      {method === 'shopify' &&
        (shop ? (
          <p className="text-sm" style={{ color: 'var(--soft)' }}>
            Connected to {shop}
          </p>
        ) : (
          <div className="ob-field">
            <label className="ob-label">Shopify domain</label>
            <input
              type="text"
              className="ob-input"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="store.myshopify.com"
            />
          </div>
        ))}

      {method === 'sheet' && (
        <div className="ob-field">
          <label className="ob-label">Paste name, price, link and stock columns</label>
          <textarea
            className="ob-textarea"
            rows={5}
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder={'Name, Price, Link, Stock\nMorning Roast, $24, https://yourbrand.com/roast, in'}
          />
        </div>
      )}

      {(method === 'photos' || method === 'menu') && (
        <div className="space-y-3">
          <div className="ob-field">
            <label className="ob-label">{method === 'photos' ? 'Product photos' : 'Menu or price list (image or PDF)'}</label>
            <input
              className="ob-input"
              type="file"
              multiple={method === 'photos'}
              accept={`image/jpeg,image/png,image/webp${method === 'menu' ? ',application/pdf' : ''}`}
              onChange={(event) => setFiles(Array.from(event.target.files || []))}
            />
          </div>
          {method === 'photos' && (
            <label className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={ownPhotos}
                onChange={(event) => setOwnPhotos(event.target.checked)}
                className="w-4 h-4 accent-[#2a3bff]"
              />
              <span>These are my own photos</span>
            </label>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          className="s-btn ob-btn-sm"
          disabled={busy || (method === 'website' && (!ownsDomain || !source.trim()))}
          onClick={() => void handleRead(method)}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {busy
            ? 'Working...'
            : method === 'manual'
              ? 'Add an offer'
              : method === 'shopify' && !shop
                ? 'Connect Shopify'
                : 'Read offers'}
        </button>

        {method === 'photos' && instagramConnected && (
          <button
            type="button"
            className="s-btn-line ob-btn-sm"
            disabled={busy}
            onClick={() => void handleRead('instagram')}
          >
            Import our Instagram images
          </button>
        )}
      </div>
    </div>
  )
}
