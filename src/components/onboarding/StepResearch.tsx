'use client'

import React, { useState } from 'react'
import { ArrowLeft, Check, ExternalLink, Loader2, Pencil, RefreshCw, Sparkles, X } from 'lucide-react'
import type { BrandResearch } from '@/actions/research'
import type { AuditAccount, AuditPost, OnboardingAudit } from '@/lib/onboarding-contracts'
import type { Offer } from '@/lib/offers/catalog'
import {
  inferOfferType,
  mergeImportedIntoDrafts,
  type OnboardingOfferDraft,
} from '@/lib/offers/remember'
import { OfferImportPanel, type OfferImportMethod } from '@/components/offers/OfferImportPanel'
import { InlineAIEditBox } from '@/components/studio/InlineAIEditBox'
import { stripLongDashes } from '@/lib/text-hygiene'

const OFFER_TYPES: Array<{ value: Offer['type']; label: string }> = [
  { value: 'product', label: 'Product' },
  { value: 'service', label: 'Service' },
  { value: 'bundle', label: 'Bundle' },
  { value: 'event', label: 'Event' },
]

/* eslint-disable @next/next/no-img-element */

const PLAIN_SECTIONS: Array<{
  key: keyof Pick<BrandResearch, 'summary' | 'audienceInsight' | 'uspHypothesis' | 'communicationStyle'>
  label: string
  rows: number
}> = [
  { key: 'summary', label: 'What you sell', rows: 4 },
  { key: 'audienceInsight', label: 'Who it is for', rows: 4 },
  { key: 'uspHypothesis', label: 'Positioning', rows: 3 },
  { key: 'communicationStyle', label: 'Tone', rows: 2 },
]

const PLATFORM_NAMES: Record<AuditAccount['platform'], string> = {
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
}

export interface StepResearchProps {
  brandId: string
  brandName: string
  research: BrandResearch | null
  researchStatus: string | null
  researchError: string | null
  offerDrafts: OnboardingOfferDraft[]
  shopifyEnabled?: boolean
  shopDomain?: string
  audit: OnboardingAudit | null
  auditLoading: boolean
  auditProgressText: string | null
  committing: boolean
  onUpdateField: (key: keyof BrandResearch, value: string | string[]) => void
  onOfferDraftsChange: (next: OnboardingOfferDraft[]) => void
  onRetryResearch: () => void
  onRetryAudit: () => void
  onBack: () => void
  onApprove: () => void
}

function AuditPostCard({ post }: { post: AuditPost }) {
  return (
    <a
      href={post.link}
      target="_blank"
      rel="noreferrer"
      className="flex items-start gap-3 p-3 rounded-2xl transition-opacity hover:opacity-85"
      style={{ backgroundColor: 'var(--paper)', border: '1px solid var(--line)', textDecoration: 'none' }}
    >
      {post.picture && (
        <img
          src={post.picture}
          alt={post.firstLine || `${post.format} post`}
          className="w-16 h-16 rounded-xl object-cover shrink-0"
        />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--soft)' }}>
          <span>
            {post.format} &middot; {post.date}
          </span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </div>
        {post.firstLine && (
          <p className="text-sm font-medium line-clamp-2">{stripLongDashes(post.firstLine)}</p>
        )}
        <div className="text-xs" style={{ color: 'var(--soft)' }}>
          {typeof post.likes === 'number'
            ? `${post.likes} ${post.likes === 1 ? 'like' : 'likes'}`
            : 'Likes hidden'}{' '}
          &middot;{' '}
          {typeof post.comments === 'number'
            ? `${post.comments} ${post.comments === 1 ? 'comment' : 'comments'}`
            : 'Comments hidden'}
        </div>
      </div>
    </a>
  )
}

export function StepResearch({
  brandId,
  brandName,
  research,
  researchStatus,
  researchError,
  offerDrafts,
  shopifyEnabled = false,
  shopDomain,
  audit,
  auditLoading,
  auditProgressText,
  committing,
  onUpdateField,
  onOfferDraftsChange,
  onRetryResearch,
  onRetryAudit,
  onBack,
  onApprove,
}: StepResearchProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [aiKey, setAiKey] = useState<string | null>(null)
  const [draftVal, setDraftVal] = useState('')
  const [newOfferName, setNewOfferName] = useState('')
  const [newOfferType, setNewOfferType] = useState<Offer['type']>('product')
  const [importOpen, setImportOpen] = useState(false)
  const [importNotice, setImportNotice] = useState<string | null>(null)

  const importMethods: OfferImportMethod[] = shopifyEnabled ? ['shopify', 'menu', 'sheet'] : ['menu', 'sheet']

  const addOffer = () => {
    const clean = newOfferName.trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (offerDrafts.some((o) => o.name.trim().toLowerCase() === key)) {
      setNewOfferName('')
      return
    }
    const id = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    onOfferDraftsChange([...offerDrafts, { id, name: clean, type: newOfferType }])
    setNewOfferName('')
    setNewOfferType(inferOfferType('', research))
  }

  const updateDraft = (id: string, patch: Partial<OnboardingOfferDraft>) => {
    onOfferDraftsChange(offerDrafts.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  const removeDraft = (id: string) => {
    onOfferDraftsChange(offerDrafts.filter((item) => item.id !== id))
  }

  const handleImportedOffers = (imported: Offer[]) => {
    const merged = mergeImportedIntoDrafts(offerDrafts, imported)
    onOfferDraftsChange(merged)
    setImportNotice(
      imported.length === 1 ? 'Added 1 offer from your import.' : `Added ${imported.length} offers from your import.`
    )
    setImportOpen(false)
  }

  return (
    <div className="ob-stack" data-testid="step-research">
      <div className="space-y-3">
        <p className="ob-kicker">What BLANC found</p>
        <h1 className="ob-title">Check our notes on {brandName || 'your brand'}.</h1>
        <p className="ob-lead">
          Edit anything directly or ask BLANC to rewrite a section. Below that is what stood out from recent posts.
        </p>
      </div>

      {/* Research sections */}
      {!research ? (
        <div className="ob-section space-y-3" data-testid="research-pending">
          {researchError ? (
            <>
              <p className="text-base font-medium">{researchError}</p>
              <button type="button" onClick={onRetryResearch} className="s-btn-line ob-btn-sm w-fit">
                <RefreshCw className="w-4 h-4" /> Try reading again
              </button>
            </>
          ) : (
            <div className="inline-flex items-center gap-3 text-base">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>{researchStatus || 'Reading your website...'}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {PLAIN_SECTIONS.map((field) => {
            const val = String(research[field.key] || '').replace(/\[Hypothesis\s*-\s*verify\]\s*/gi, '').trim()
            const isEditing = editingKey === field.key
            const isAi = aiKey === field.key

            return (
              <section key={field.key} className="ob-section">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="ob-subhead">{field.label}</h2>
                  {!isEditing && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingKey(null)
                          setAiKey(isAi ? null : field.key)
                        }}
                        className="s-btn-line ob-btn-sm"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Edit with AI
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAiKey(null)
                          setEditingKey(field.key)
                          setDraftVal(val)
                        }}
                        className="s-btn-line ob-btn-sm"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={field.rows}
                      aria-label={field.label}
                      value={draftVal}
                      onChange={(e) => setDraftVal(e.target.value)}
                      autoFocus
                      className="ob-textarea"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingKey(null)}
                        className="s-btn-line ob-btn-sm"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateField(field.key, draftVal)
                          setEditingKey(null)
                        }}
                        className="s-btn ob-btn-sm"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-base leading-relaxed whitespace-pre-wrap">
                    {val || 'Not captured yet. Click Edit to add it.'}
                  </p>
                )}

                {isAi && (
                  <div
                    style={
                      {
                        '--studio-bg': '#fff8ee',
                        '--studio-surface': '#ffffff',
                        '--studio-ink': '#1b1b1f',
                        '--studio-ink-muted': '#5b5963',
                        '--studio-border': '#e7e2e6',
                        '--studio-border-strong': '#cfc9cd',
                        '--studio-accent': '#2a3bff',
                        '--studio-accent-ink': '#ffffff',
                      } as React.CSSProperties
                    }
                  >
                    <InlineAIEditBox
                      brandId={brandId}
                      brandName={research.brandName || brandName}
                      industry={research.industry || 'General'}
                      sectionLabel={field.label}
                      currentContent={val}
                      contextSummary={research.summary}
                      onApply={(nextVal) => onUpdateField(field.key, nextVal)}
                      onClose={() => setAiKey(null)}
                    />
                  </div>
                )}
              </section>
            )
          })}

          {/* Offers / products */}
          <section className="ob-section" data-testid="step7-offers-box">
            <h2 className="ob-subhead">Offers</h2>
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              The real products, services, bundles, or events BLANC can talk about.
            </p>

            {offerDrafts.length > 0 ? (
              <div className="space-y-2.5" data-testid="step7-offers-list">
                {offerDrafts.map((item, idx) => (
                  <div
                    key={item.id}
                    className="ob-offer-row"
                    data-offer-draft-row={item.id}
                  >
                    <input
                      type="text"
                      aria-label={`Offer ${idx + 1} name`}
                      value={item.name}
                      onChange={(e) => updateDraft(item.id, { name: e.target.value })}
                      placeholder="Offer name"
                      className="ob-input ob-offer-name"
                    />
                    <select
                      aria-label={`Offer ${idx + 1} type`}
                      value={item.type}
                      onChange={(e) => updateDraft(item.id, { type: e.target.value as Offer['type'] })}
                      className="ob-input ob-offer-type"
                    >
                      {OFFER_TYPES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove ${item.name || `offer ${idx + 1}`}`}
                      onClick={() => removeDraft(item.id)}
                      className="ob-icon-remove"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-sm" style={{ color: 'var(--soft)' }}>
                None listed yet.
              </span>
            )}

            <div className="ob-offer-row pt-1">
              <input
                type="text"
                aria-label="Add an offer"
                value={newOfferName}
                onChange={(e) => {
                  const val = e.target.value
                  setNewOfferName(val)
                  setNewOfferType(inferOfferType(val, research))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addOffer()
                  }
                }}
                placeholder="Add a product, service, bundle, or event"
                className="ob-input ob-offer-name"
              />
              <select
                aria-label="New offer type"
                value={newOfferType}
                onChange={(e) => setNewOfferType(e.target.value as Offer['type'])}
                className="ob-input ob-offer-type"
              >
                {OFFER_TYPES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button type="button" onClick={addOffer} className="s-btn-line ob-btn-sm shrink-0">
                Add
              </button>
            </div>

            {importNotice && (
              <p role="status" className="ob-notice-ok">
                {importNotice}
              </p>
            )}

            <div className="space-y-2 pt-1">
              <p className="text-sm" style={{ color: 'var(--soft)' }}>
                Prices and photos come later, only when a post needs them.
              </p>
              <button
                type="button"
                onClick={() => {
                  setImportNotice(null)
                  setImportOpen((open) => !open)
                }}
                className="ob-link-btn"
                data-testid="toggle-offer-import"
              >
                Have a shop or price list? Import it
              </button>
            </div>

            {importOpen && (
              <OfferImportPanel
                brandId={brandId}
                methods={importMethods}
                shop={shopDomain}
                title="Import from a shop or price list"
                compact
                onImported={handleImportedOffers}
                onClose={() => setImportOpen(false)}
              />
            )}
          </section>
        </div>
      )}

      {/* Short audit section */}
      <div className="space-y-4 pt-4" data-testid="onboarding-audit">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="ob-subhead">Recent posts audit</h2>
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              What is working for you and the competitors you confirmed.
            </p>
          </div>
          {!auditLoading && audit && (
            <button type="button" onClick={onRetryAudit} className="s-btn-line ob-btn-sm">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh audit
            </button>
          )}
        </div>

        {auditLoading ? (
          <div className="ob-section inline-flex items-center gap-3 text-base" data-testid="audit-loading">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>{auditProgressText || `Reading recent posts for ${brandName || 'your brand'}...`}</span>
          </div>
        ) : !audit || audit.accounts.length === 0 ? (
          <div className="ob-section text-sm" style={{ color: 'var(--soft)' }}>
            No public post history was checked yet. You can still continue and add competitors later.
          </div>
        ) : (
          <div className="space-y-4">
            {audit.accounts.map((acc, idx) => {
              const platName = PLATFORM_NAMES[acc.platform] || acc.platform

              if (acc.status === 'failed') {
                return (
                  <div
                    key={`${acc.name}-${acc.platform}-${idx}`}
                    className="ob-section text-base"
                    data-testid="audit-failed-account"
                  >
                    <p style={{ color: 'var(--soft)' }}>
                      {acc.note || `Couldn't read ${platName} for ${acc.name}, moving on.`}
                    </p>
                  </div>
                )
              }

              if (!acc.enoughData && !acc.best.length) {
                return (
                  <div
                    key={`${acc.name}-${acc.platform}-${idx}`}
                    className="ob-section space-y-1"
                    data-testid="audit-thin-account"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-lg">
                        {acc.name} on {platName}
                      </h3>
                      <span className="text-sm" style={{ color: 'var(--soft)' }}>
                        {acc.postsRead} {acc.postsRead === 1 ? 'post' : 'posts'} read
                      </span>
                    </div>
                    <p className="text-base" style={{ color: 'var(--soft)' }}>
                      {acc.note || `Only ${acc.postsRead} posts with likes, not enough to call winners`}
                    </p>
                  </div>
                )
              }

              return (
                <section
                  key={`${acc.name}-${acc.platform}-${idx}`}
                  className="ob-section space-y-5"
                  data-testid="audit-normal-account"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--soft)' }}>
                        {acc.side === 'brand' ? 'Your page' : 'Competitor'}
                      </span>
                      <h3 className="font-semibold text-xl">
                        {acc.name} on {platName}
                      </h3>
                    </div>
                    <div className="text-sm" style={{ color: 'var(--soft)' }}>
                      {acc.postsRead} {acc.postsRead === 1 ? 'post' : 'posts'} read
                      {acc.usual !== null ? ` \u00b7 Usual: ${acc.usual} likes + comments` : ''}
                    </div>
                  </div>

                  {acc.tryThis.length > 0 && (
                    <div className="rounded-2xl p-4 space-y-2" style={{ backgroundColor: 'var(--mint)' }}>
                      <div className="text-sm font-semibold">What the best posts share</div>
                      <ul className="space-y-1.5 text-base">
                        {acc.tryThis.map((tip) => (
                          <li key={tip}>{stripLongDashes(tip)}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {acc.best.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-sm font-semibold">Best posts</div>
                      <div className="space-y-2">
                        {acc.best.slice(0, 5).map((p) => (
                          <AuditPostCard key={p.link} post={p} />
                        ))}
                      </div>
                    </div>
                  )}

                  {acc.worst.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-sm font-semibold" style={{ color: 'var(--soft)' }}>
                        Weakest posts
                      </div>
                      <div className="space-y-2">
                        {acc.worst.slice(0, 5).map((p) => (
                          <AuditPostCard key={p.link} post={p} />
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </div>

      <div className="ob-nav-bar">
        <button type="button" onClick={onBack} className="s-btn-line" disabled={committing}>
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
        <div className="ob-nav-right">
          <button
            type="button"
            onClick={onApprove}
            disabled={committing || !research}
            className="s-btn"
            data-testid="looks-right-btn"
          >
            {committing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />}
            {committing ? 'Saving...' : 'Looks right'}
          </button>
        </div>
      </div>
    </div>
  )
}
