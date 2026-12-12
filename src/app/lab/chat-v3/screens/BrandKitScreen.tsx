'use client'

import { chatPhotoAccept } from '@/lib/media-upload'
import Image from 'next/image'
import { useRef, useState, type FormEvent } from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Edit3,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react'
import { BrandBrain } from '../../brand-brain/brain'
import { BrandLogoMark } from './BrandLogoMark'
import type { BrandKitScreenProps, KitItem, KitSection, KitSectionKey } from './types'
import s from './screens.module.css'

export default function BrandKitScreen({
  brand,
  kitStatus,
  sections: initialSections,
  products: initialProducts,
  voiceSpec,
  lookSpec,
  onSelectSection,
  onAddItem,
  onEditItem,
  onRemoveItem,
  onReviewDecision,
  onFinishReview,
  onUndoRule,
  onProductAction,
  onUploadPhoto,
  onAskAbout,
}: BrandKitScreenProps) {
  const [sections, setSections] = useState<KitSection[]>(initialSections)
  const [activeId, setActiveId] = useState<KitSectionKey>(initialSections[0]?.id ?? 'facts')
  const [products, setProducts] = useState(initialProducts)
  const [isReady, setIsReady] = useState(kitStatus.ready)
  const [reviewedCount, setReviewedCount] = useState(kitStatus.reviewedCount)
  const [receipt, setReceipt] = useState<string | null>(null)

  // In-place Add & Edit states
  const [addingIn, setAddingIn] = useState<KitSectionKey | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [newGuidance, setNewGuidance] = useState('')

  const [editingItem, setEditingItem] = useState<{ sectionId: KitSectionKey; itemId: string } | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editGuidance, setEditGuidance] = useState('')

  // Product library inline edit/add
  const [addingProduct, setAddingProduct] = useState(false)
  const [newProdName, setNewProdName] = useState('')
  const [newProdPrice, setNewProdPrice] = useState('')
  const [productFile, setProductFile] = useState<File>()
  const [productError, setProductError] = useState('')
  const [savingPhoto, setSavingPhoto] = useState(false)
  const [renamingProdId, setRenamingProdId] = useState<string | null>(null)
  const [renameProdValue, setRenameProdValue] = useState('')
  const [prodReceipt, setProdReceipt] = useState<string | null>(null)

  const brainAnchorRef = useRef<HTMLDivElement>(null)
  const sectionHeadingRef = useRef<HTMLHeadingElement>(null)

  const activeSection = sections.find((sec) => sec.id === activeId) ?? sections[0]
  const pendingReviewItems = sections.flatMap((sec) =>
    sec.items.filter((item) => item.needsReview).map((item) => ({ sectionId: sec.id, sectionTitle: sec.title, item })),
  )

  function selectSection(id: KitSectionKey) {
    setActiveId(id)
    setAddingIn(null)
    setEditingItem(null)
    onSelectSection(id)
  }

  function handleAddSubmit(event: FormEvent<HTMLFormElement>, sectionId: KitSectionKey) {
    event.preventDefault()
    const title = newTitle.trim()
    const guidance = newGuidance.trim()
    if (!title || !guidance) return
    const created: KitItem = {
      id: `custom_${Date.now()}`,
      title,
      guidance,
      evidence: {
        origin: 'Added by owner',
        excerpt: guidance,
        observedDate: 'Today',
        confidence: 'High',
        confirmed: true,
        confirmedBy: 'Owner',
        confirmedAt: 'Just now',
        history: ['Added in place on Brand Kit'],
      },
    }
    setSections((prev) =>
      prev.map((sec) =>
        sec.id === sectionId
          ? {
              ...sec,
              status: 'ready',
              items: [...sec.items, created],
              checkedCount: sec.checkedCount + 1,
              totalCount: sec.totalCount + 1,
            }
          : sec,
      ),
    )
    onAddItem(sectionId, { title, guidance })
    setNewTitle('')
    setNewGuidance('')
    setAddingIn(null)
    setReceipt(`Added “${title}” to ${activeSection.title}. Upcoming drafts will read this version.`)
  }

  function startEdit(sectionId: KitSectionKey, item: KitItem) {
    setEditingItem({ sectionId, itemId: item.id })
    setEditTitle(item.title)
    setEditGuidance(item.guidance)
  }

  function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingItem) return
    const title = editTitle.trim()
    const guidance = editGuidance.trim()
    if (!title || !guidance) return
    const { sectionId, itemId } = editingItem
    setSections((prev) =>
      prev.map((sec) =>
        sec.id === sectionId
          ? {
              ...sec,
              items: sec.items.map((it) =>
                it.id === itemId
                  ? {
                      ...it,
                      title,
                      guidance,
                      needsReview: false,
                      evidence: {
                        ...it.evidence,
                        confirmed: true,
                        confirmedBy: 'Owner',
                        confirmedAt: 'Just now',
                        history: [...(it.evidence.history ?? []), 'Edited by owner just now'],
                      },
                    }
                  : it,
              ),
            }
          : sec,
      ),
    )
    onEditItem(sectionId, itemId, { title, guidance })
    setEditingItem(null)
    setReceipt(`Saved edit to “${title}”. Affected upcoming posts will be rechecked automatically.`)
  }

  function handleRemove(sectionId: KitSectionKey, item: KitItem) {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.id !== sectionId) return sec
        const remaining = sec.items.filter((it) => it.id !== item.id)
        return {
          ...sec,
          items: remaining,
          status: remaining.length === 0 ? 'empty' : sec.status,
          totalCount: remaining.length,
          checkedCount: Math.min(sec.checkedCount, remaining.length),
        }
      }),
    )
    onRemoveItem(sectionId, item.id)
    setReceipt(`Removed “${item.title}”. BLANC will leave it out of upcoming drafts.`)
  }

  function handleReviewDecision(sectionId: KitSectionKey, item: KitItem, decision: 'keep' | 'fix' | 'remove') {
    if (decision === 'fix') {
      selectSection(sectionId)
      startEdit(sectionId, item)
      onReviewDecision(sectionId, item.id, 'fix')
      return
    }
    if (decision === 'remove') {
      handleRemove(sectionId, item)
      onReviewDecision(sectionId, item.id, 'remove')
      setReviewedCount((c) => Math.min(kitStatus.totalReviewCount, c + 1))
      return
    }
    setSections((prev) =>
      prev.map((sec) =>
        sec.id === sectionId
          ? {
              ...sec,
              status: 'ready',
              checkedCount: Math.min(sec.totalCount, sec.checkedCount + 1),
              items: sec.items.map((it) =>
                it.id === item.id
                  ? { ...it, needsReview: false, evidence: { ...it.evidence, confirmed: true, confirmedBy: 'Owner', confirmedAt: 'Just now' } }
                  : it,
              ),
            }
          : sec,
      ),
    )
    setReviewedCount((c) => Math.min(kitStatus.totalReviewCount, c + 1))
    onReviewDecision(sectionId, item.id, 'keep')
    setReceipt(`Confirmed “${item.title}”. Any post waiting on this fact can now move forward.`)
  }

  function handleUndoLearned(item: KitItem) {
    setSections((prev) =>
      prev.map((sec) =>
        sec.id === 'learned'
          ? {
              ...sec,
              items: sec.items.map((it) =>
                it.id === item.id ? { ...it, ruleStatus: it.ruleStatus === 'undone' ? 'active' : 'undone' } : it,
              ),
            }
          : sec,
      ),
    )
    onUndoRule(item.id)
    setReceipt(
      item.ruleStatus === 'undone'
        ? `Re-enabled rule “${item.title}”.`
        : `Undid rule “${item.title}”. Only future affected drafts will change.`,
    )
  }

  async function handleAddProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!newProdName.trim() || savingPhoto) return
    if (onUploadPhoto && !productFile) { setProductError('Choose a product photo first.'); return }
    setProductError('')
    setSavingPhoto(true)
    try {
      const uploaded = productFile && onUploadPhoto ? await onUploadPhoto(productFile) : undefined
      const created = {
        id: `prod_custom_${Date.now()}`,
        name: newProdName.trim(),
        priceFormatted: newProdPrice.trim() || 'Price on request',
        photo: uploaded || products[0]?.photo || '/sample/marlow/roast.jpg',
        photoAlt: `${newProdName.trim()} product photo`,
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 0,
        updatedAt: 'Just now',
      }
      await onProductAction(created.id, 'add', { name: created.name, price: created.priceFormatted, photo: created.photo })
      setProducts(previous => [...previous, created])
      setNewProdName('')
      setNewProdPrice('')
      setProductFile(undefined)
      setAddingProduct(false)
      setProdReceipt(`Added “${created.name}” to your product library.`)
    } catch (issue) {
      setProductError(issue instanceof Error ? issue.message : 'I couldn’t save that photo.')
    } finally {
      setSavingPhoto(false)
    }
  }

  return (
    <div>
      <div className={s.pageHeader}>
        <div className={s.nameplate}>
          <span className={s.eyebrow}>
            <span className={s.node} data-tone={isReady ? 'green' : 'sun'} aria-hidden="true" />
            Brand Kit
          </span>
          <h1 className={s.h1}>{brand.name}</h1>
          <p className={s.lead}>
            Short, agreed guidance your team writes and designs from. Evidence stays tucked behind every line—never raw scrapes.
          </p>
        </div>
        <div className={s.actionRow}>
          <button
            type="button"
            className={s.askButton}
            onClick={() => onAskAbout({ section: 'Brand Kit', itemId: brand.id, label: `${brand.name} Brand Kit` })}
          >
            <MessageCircle size={14} aria-hidden="true" /> Ask about Brand Kit
          </button>
        </div>
      </div>

      <section ref={brainAnchorRef} className={s.brainZone} aria-label="Brand Kit map">
        <BrandBrain embedded initial="orbit" activeChapter={sections.findIndex(section => section.id === activeId)}
          examples={[{ name: brand.name, image: brand.logoUrl || '', chapters: sections.map(section => ({
            title: section.title, detail: section.summary, state: section.status === 'ready' ? 'checked' : section.status === 'empty' ? 'empty' : 'draft',
          })) }]}
          onChapter={index => { selectSection(sections[index].id); sectionHeadingRef.current?.focus() }}
          fallback={<nav aria-label="Brand Kit map" className={s.sectionIndexGrid}>{sections.map(section => (
            <button key={section.id} type="button" className={s.sectionIndexBtn}
              aria-current={section.id === activeId ? 'true' : undefined}
              onClick={() => { selectSection(section.id); sectionHeadingRef.current?.focus() }}>
              {section.title}
            </button>
          ))}</nav>} />
      </section>

      {/* K14 Review and status banner */}
      <section
        className={s.section}
        data-tone={kitStatus.saveError ? 'alert' : isReady ? 'mint' : 'vanilla'}
        style={{ marginBottom: 16 }}
        aria-labelledby="kit-review-status"
      >
        <div className={s.sectionHeader} style={{ marginBottom: pendingReviewItems.length ? 12 : 0 }}>
          <div>
            <h2 id="kit-review-status" className={s.h2}>
              {isReady ? 'Brand Kit is Ready' : `Quick review · ${reviewedCount} of ${kitStatus.totalReviewCount} checked`}
            </h2>
            <p className={s.meta} style={{ marginTop: 4 }}>
              {kitStatus.saveError ?? kitStatus.pendingImpactNote ?? 'Your team uses this confirmed version for every draft.'}
            </p>
          </div>
          {!isReady && (
            <button
              type="button"
              className={s.primaryBtn}
              onClick={() => {
                setIsReady(true)
                setReviewedCount(kitStatus.totalReviewCount)
                onFinishReview()
                setReceipt('Brand Kit marked Ready. BLANC will use this version for upcoming posts.')
              }}
            >
              <Check size={16} aria-hidden="true" /> Mark Brand Kit Ready
            </button>
          )}
        </div>

        {pendingReviewItems.length > 0 && (
          <ul className={s.dividerList}>
            {pendingReviewItems.map(({ sectionId, sectionTitle, item }) => (
              <li key={item.id}>
                <strong>{sectionTitle}: {item.title}</strong>
                <p style={{ margin: '4px 0' }}>{item.reviewPrompt ?? item.guidance}</p>
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.primaryBtn}
                    onClick={() => handleReviewDecision(sectionId, item, 'keep')}
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    onClick={() => handleReviewDecision(sectionId, item, 'fix')}
                  >
                    Fix in place
                  </button>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    onClick={() => handleReviewDecision(sectionId, item, 'remove')}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {receipt && (
        <div className={s.receipt} role="status" style={{ marginBottom: 16 }}>
          <div className={s.receiptText}>
            <strong>Done</strong>
            <span>{receipt}</span>
          </div>
          <button type="button" className={s.linkBtn} onClick={() => setReceipt(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Main 10-section editor layout */}
      <div className={s.kitLayout}>
        <aside className={s.kitSidebar} aria-label="Section list">
          {sections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              className={s.kitNavBtn}
              aria-current={activeId === sec.id ? 'true' : undefined}
              onClick={() => selectSection(sec.id)}
            >
              <span>{sec.number}. {sec.title}</span>
              <span className={s.meta} style={{ color: activeId === sec.id ? '#fff' : undefined }}>
                {sec.items.length === 0 ? 'Empty' : sec.items.length}
              </span>
            </button>
          ))}
        </aside>

        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          {/* Active Section (K01–K10) */}
          <section className={s.section} aria-labelledby="active-kit-section-heading">
            <div className={s.sectionHeader}>
              <div>
                <span className={s.meta}>Section {activeSection.number} of 10</span>
                <h2
                  id="active-kit-section-heading"
                  ref={sectionHeadingRef}
                  tabIndex={-1}
                  className={s.h2}
                  style={{ marginTop: 2 }}
                >
                  {activeSection.title}
                </h2>
                <p style={{ margin: '6px 0 0' }}>{activeSection.summary}</p>
              </div>
              <div className={s.actionRow} style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className={s.primaryBtn}
                  onClick={() => {
                    setAddingIn(activeSection.id)
                    setEditingItem(null)
                  }}
                >
                  <Plus size={15} aria-hidden="true" /> Add to {activeSection.title}
                </button>
                <button
                  type="button"
                  className={s.askButton}
                  aria-label={`Ask about this: ${activeSection.title}`}
                  onClick={() =>
                    onAskAbout({
                      section: `Brand Kit · ${activeSection.title}`,
                      itemId: activeSection.id,
                      label: activeSection.title,
                    })
                  }
                >
                  <MessageCircle size={14} aria-hidden="true" /> Ask about this
                </button>
              </div>
            </div>

            {/* Section-specific marketer highlights for Voice (K04) and Look (K05) */}
            {activeSection.id === 'voice' && voiceSpec && (
              <div style={{ padding: '12px 0', borderTop: '1px solid var(--line)', marginBottom: 8 }}>
                <strong>Voice traits:</strong> {voiceSpec.traits.join(' · ')}
                <div className={s.meta} style={{ marginTop: 4 }}>{voiceSpec.languageMix}</div>
                <div className={s.beforeAfter}>
                  <div>
                    <strong style={{ color: 'var(--green)' }}>Use words like</strong>
                    <p style={{ margin: '4px 0 0', fontSize: 13 }}>{voiceSpec.useWords.join(', ')}</p>
                  </div>
                  <div>
                    <strong style={{ color: 'var(--red)' }}>Leave out</strong>
                    <p style={{ margin: '4px 0 0', fontSize: 13 }}>{voiceSpec.avoidWords.join(', ')}</p>
                  </div>
                </div>
              </div>
            )}

            {activeSection.id === 'look' && lookSpec && (
              <div style={{ padding: '12px 0', borderTop: '1px solid var(--line)', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <BrandLogoMark brand={brand} size={40} />
                  <div>
                    <div style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: 20 }}>
                      {lookSpec.displayFont} — Headline specimen
                    </div>
                    <div className={s.meta}>{lookSpec.bodyFont} · {lookSpec.photoApproach}</div>
                  </div>
                </div>
                <div className={s.swatchRow}>
                  {lookSpec.swatches.map((sw) => (
                    <div key={sw.hex} className={s.swatchItem}>
                      <span className={s.swatchDot} style={{ background: sw.hex }} aria-hidden="true" />
                      <div>
                        <strong style={{ fontSize: 13 }}>{sw.name}</strong>{' '}
                        <span className={s.meta}>{sw.hex}</span>
                        <div className={s.meta}>{sw.job}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* In-place Add form */}
            {addingIn === activeSection.id && (
              <form className={s.inlineForm} onSubmit={(e) => handleAddSubmit(e, activeSection.id)}>
                <h3 className={s.h3}>Add to {activeSection.title}</h3>
                <div className={s.field}>
                  <label htmlFor="kit-add-title">Short title</label>
                  <input
                    id="kit-add-title"
                    className={s.input}
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={`e.g. New rule or fact for ${activeSection.title.toLowerCase()}`}
                  />
                </div>
                <div className={s.field}>
                  <label htmlFor="kit-add-guidance">Guidance for Blanc</label>
                  <textarea
                    id="kit-add-guidance"
                    className={s.textarea}
                    required
                    value={newGuidance}
                    onChange={(e) => setNewGuidance(e.target.value)}
                    placeholder="Write in plain words what Blanc should know or do."
                  />
                </div>
                <div className={s.actionRow}>
                  <button type="submit" className={s.primaryBtn}>
                    <Check size={15} aria-hidden="true" /> Save item
                  </button>
                  <button type="button" className={s.secondaryBtn} onClick={() => setAddingIn(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* Empty section state: "Not known yet" + the one question that would fill it */}
            {activeSection.items.length === 0 ? (
              <div style={{ padding: '18px 0', borderTop: '1px solid var(--line)' }}>
                <span className={s.badge} data-status="empty">Not known yet</span>
                <p style={{ margin: '10px 0 8px', fontSize: 16, fontWeight: 600 }}>
                  {activeSection.emptyQuestion}
                </p>
                <p className={s.meta}>
                  You only need to fill this in if it changes what Blanc writes or designs.
                </p>
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.primaryBtn}
                    onClick={() => setAddingIn(activeSection.id)}
                  >
                    <Plus size={15} aria-hidden="true" /> Answer and add
                  </button>
                </div>
              </div>
            ) : (
              <ul className={s.dividerList}>
                {activeSection.items.map((item) => {
                  const isEditing = editingItem?.sectionId === activeSection.id && editingItem.itemId === item.id
                  return (
                    <li key={item.id}>
                      {isEditing ? (
                        <form className={s.inlineForm} style={{ borderTop: 0, marginTop: 0 }} onSubmit={handleEditSubmit}>
                          <div className={s.field}>
                            <label htmlFor={`edit-title-${item.id}`}>Title</label>
                            <input
                              id={`edit-title-${item.id}`}
                              className={s.input}
                              required
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                            />
                          </div>
                          <div className={s.field}>
                            <label htmlFor={`edit-guidance-${item.id}`}>Guidance</label>
                            <textarea
                              id={`edit-guidance-${item.id}`}
                              className={s.textarea}
                              required
                              value={editGuidance}
                              onChange={(e) => setEditGuidance(e.target.value)}
                            />
                          </div>
                          <div className={s.actionRow}>
                            <button type="submit" className={s.primaryBtn}>
                              <Check size={15} aria-hidden="true" /> Save changes
                            </button>
                            <button type="button" className={s.secondaryBtn} onClick={() => setEditingItem(null)}>
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                            <div>
                              <strong style={{ fontSize: 16 }}>{item.title}</strong>
                              {item.metaTag && (
                                <span className={s.badge} style={{ marginLeft: 8 }}>{item.metaTag}</span>
                              )}
                              {item.ruleStatus && (
                                <span className={s.badge} data-status={item.ruleStatus === 'active' ? 'active' : 'shelved'} style={{ marginLeft: 8 }}>
                                  {item.ruleStatus === 'active' ? 'Active rule' : 'Undone'}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className={s.secondaryBtn}
                                style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                                aria-label={`Edit ${item.title}`}
                                onClick={() => startEdit(activeSection.id, item)}
                              >
                                <Edit3 size={13} aria-hidden="true" /> Edit
                              </button>
                              <button
                                type="button"
                                className={s.secondaryBtn}
                                style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                                aria-label={`Remove ${item.title}`}
                                onClick={() => handleRemove(activeSection.id, item)}
                              >
                                <Trash2 size={13} aria-hidden="true" /> Remove
                              </button>
                            </div>
                          </div>

                          <p style={{ margin: '6px 0' }}>{item.guidance}</p>

                          {item.goodExample && item.badExample && (
                            <div className={s.beforeAfter}>
                              <div>
                                <strong style={{ color: 'var(--green)' }}>Sounds like us</strong>
                                <p style={{ margin: '4px 0 0', fontSize: 14 }}>“{item.goodExample}”</p>
                              </div>
                              <div>
                                <strong style={{ color: 'var(--red)' }}>Leave out</strong>
                                <p style={{ margin: '4px 0 0', fontSize: 14 }}>“{item.badExample}”</p>
                              </div>
                            </div>
                          )}

                          {item.beforeText && item.afterText && (
                            <div className={s.beforeAfter}>
                              <div>
                                <strong className={s.meta}>Before your edit</strong>
                                <p style={{ margin: '4px 0 0', fontSize: 14 }}>{item.beforeText}</p>
                              </div>
                              <div>
                                <strong style={{ color: 'var(--blue)' }}>After your edit</strong>
                                <p style={{ margin: '4px 0 0', fontSize: 14 }}>{item.afterText}</p>
                              </div>
                            </div>
                          )}

                          {item.affectedPosts && item.affectedPosts.length > 0 && (
                            <p className={s.meta} style={{ marginTop: 6 }}>
                              Used in upcoming posts: {item.affectedPosts.join(', ')}
                            </p>
                          )}

                          {activeSection.id === 'learned' && (
                            <div className={s.actionRow}>
                              <button
                                type="button"
                                className={s.secondaryBtn}
                                onClick={() => handleUndoLearned(item)}
                              >
                                <Undo2 size={14} aria-hidden="true" />{' '}
                                {item.ruleStatus === 'undone' ? 'Re-apply rule' : 'Undo this rule'}
                              </button>
                            </div>
                          )}

                          {/* K13 Evidence tucked cleanly behind each item */}
                          <details className={s.evidenceDetails}>
                            <summary>
                              <ChevronDown size={14} aria-hidden="true" />
                              Source & evidence · {item.evidence.origin} ({item.evidence.observedDate})
                            </summary>
                            <div className={s.evidenceBody}>
                              <div>
                                <strong>Origin:</strong> {item.evidence.origin} ·{' '}
                                <strong>Observed:</strong> {item.evidence.observedDate} ·{' '}
                                <strong>Confidence:</strong> {item.evidence.confidence}
                              </div>
                              <blockquote style={{ margin: '4px 0', paddingLeft: 10, borderLeft: '2px solid var(--blue)' }}>
                                {item.evidence.excerpt}
                              </blockquote>
                              <div className={s.meta}>
                                {item.evidence.confirmed
                                  ? `Confirmed by ${item.evidence.confirmedBy ?? 'Owner'}${item.evidence.confirmedAt ? ` on ${item.evidence.confirmedAt}` : ''}`
                                  : 'Awaiting owner confirmation'}
                              </div>
                              {item.evidence.history && item.evidence.history.length > 0 && (
                                <div className={s.meta}>History: {item.evidence.history.join(' → ')}</div>
                              )}
                            </div>
                          </details>
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            <div className={s.actionRow} style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
              <button
                type="button"
                className={s.linkBtn}
                onClick={() => brainAnchorRef.current?.scrollIntoView({ behavior: 'auto' })}
              >
                <ArrowUp size={14} aria-hidden="true" /> Back to section map
              </button>
            </div>
          </section>

          {/* K12 Product library */}
          <section className={s.section} aria-labelledby="kit-products-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="kit-products-heading" className={s.h2}>Product library</h2>
                <span className={s.meta}>
                  Designer uses only these real photos for product posts so labels stay untouched.
                </span>
              </div>
              <div className={s.actionRow} style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className={s.secondaryBtn}
                  onClick={() => setAddingProduct((v) => !v)}
                >
                  <Plus size={15} aria-hidden="true" /> Add product
                </button>
                <button
                  type="button"
                  className={s.askButton}
                  aria-label="Ask about this: Product library"
                  onClick={() => onAskAbout({ section: 'Brand Kit · Product library', itemId: 'product_library', label: 'Product photos' })}
                >
                  <MessageCircle size={14} aria-hidden="true" /> Ask about this
                </button>
              </div>
            </div>

            {addingProduct && (
              <form className={s.inlineForm} onSubmit={handleAddProduct}>
                <div className={s.field}>
                  <label htmlFor="prod-add-name">Product name</label>
                  <input
                    id="prod-add-name"
                    className={s.input}
                    required
                    value={newProdName}
                    onChange={(e) => setNewProdName(e.target.value)}
                    placeholder="e.g. Monsoon Blend (250g)"
                  />
                </div>
                <div className={s.field}>
                  <label htmlFor="prod-add-price">Price (optional)</label>
                  <input
                    id="prod-add-price"
                    className={s.input}
                    value={newProdPrice}
                    onChange={(e) => setNewProdPrice(e.target.value)}
                    placeholder="e.g. ₹650"
                  />
                </div>
                <div className={s.actionRow}>
                  {onUploadPhoto && <label>Product photo<input type="file" accept={chatPhotoAccept} onChange={event => setProductFile(event.currentTarget.files?.[0])} /></label>}
                  <button type="submit" className={s.primaryBtn} disabled={savingPhoto}>{savingPhoto ? 'Saving photo…' : 'Save product'}</button>
                  <button type="button" className={s.secondaryBtn} onClick={() => setAddingProduct(false)}>Cancel</button>
                </div>
              </form>
            )}

            {productError && <p role="alert">{productError}</p>}
            {prodReceipt && (
              <div className={s.receipt} role="status" style={{ marginBottom: 10 }}>
                <div className={s.receiptText}>
                  <strong>Product library updated</strong>
                  <span>{prodReceipt}</span>
                </div>
                <button type="button" className={s.linkBtn} onClick={() => setProdReceipt(null)}>Dismiss</button>
              </div>
            )}

            <div className={s.productGrid}>
              {products.map((prod) => (
                <article key={prod.id} className={s.productSlot}>
                  {prod.photo && <Image src={prod.photo} alt={prod.photoAlt} width={320} height={240} unoptimized />}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                    <strong>{prod.name}</strong>
                    <span style={{ fontWeight: 700, color: 'var(--blue)' }}>{prod.priceFormatted}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className={s.badge} data-status={prod.confirmed ? 'ready' : 'needs_review'}>
                      {prod.confirmed ? 'Confirmed photo' : 'Needs confirmation'}
                    </span>
                    <span className={s.meta}>Used in {prod.usedInPostsCount} posts · {prod.updatedAt}</span>
                  </div>

                  {renamingProdId === prod.id ? (
                    <div className={s.actionRow}>
                      <label htmlFor={`rename-${prod.id}`} className={s.visuallyHidden}>New product name</label>
                      <input
                        id={`rename-${prod.id}`}
                        className={s.input}
                        value={renameProdValue}
                        onChange={(e) => setRenameProdValue(e.target.value)}
                      />
                      <button
                        type="button"
                        className={s.primaryBtn}
                        onClick={() => {
                          if (!renameProdValue.trim()) return
                          setProducts((prev) =>
                            prev.map((p) => (p.id === prod.id ? { ...p, name: renameProdValue.trim() } : p)),
                          )
                          onProductAction(prod.id, 'rename', { name: renameProdValue.trim() })
                          setRenamingProdId(null)
                          setProdReceipt(`Renamed product to “${renameProdValue.trim()}”.`)
                        }}
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className={s.actionRow}>
                      {!prod.confirmed && (
                        <button
                          type="button"
                          className={s.primaryBtn}
                          aria-label={`Confirm photo for ${prod.name}`}
                          onClick={() => {
                            setProducts((prev) => prev.map((p) => (p.id === prod.id ? { ...p, confirmed: true } : p)))
                            onProductAction(prod.id, 'confirm')
                            setProdReceipt(`Confirmed “${prod.name}” photo. Upcoming designs can use it right away.`)
                          }}
                        >
                          <Check size={14} aria-hidden="true" /> Confirm
                        </button>
                      )}
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        aria-label={`Rename ${prod.name}`}
                        onClick={() => {
                          setRenamingProdId(prod.id)
                          setRenameProdValue(prod.name)
                        }}
                      >
                        Rename
                      </button>
                      {onUploadPhoto ? <label className={s.linkBtn}>Replace photo
                        <input type="file" accept={chatPhotoAccept} disabled={savingPhoto} className={s.visuallyHidden} onChange={async event => {
                          const file = event.currentTarget.files?.[0]
                          event.currentTarget.value = ''
                          if (!file) return
                          setProductError('')
                          setSavingPhoto(true)
                          try {
                            const photo = await onUploadPhoto(file)
                            await onProductAction(prod.id, 'replace', { photo })
                            setProducts(previous => previous.map(product => product.id === prod.id ? { ...product, photo } : product))
                          } catch (issue) {
                            setProductError(issue instanceof Error ? issue.message : 'I couldn’t upload that picture.')
                          } finally {
                            setSavingPhoto(false)
                          }
                        }} />
                      </label> :                       <button
                        type="button"
                        className={s.secondaryBtn}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        aria-label={`Replace photo for ${prod.name}`}
                        onClick={() => {
                          onProductAction(prod.id, 'replace')
                          setProdReceipt(`Replacement photo requested for “${prod.name}”. Upcoming posts using it will recheck.`)
                        }}
                      >
                        <Sparkles size={13} aria-hidden="true" /> Replace photo
                      </button>
}
                      <button
                        type="button"
                        className={s.linkBtn}
                        aria-label={`Remove ${prod.name}`}
                        onClick={() => {
                          setProducts((prev) => prev.filter((p) => p.id !== prod.id))
                          onProductAction(prod.id, 'remove')
                          setProdReceipt(`Removed “${prod.name}” from active product library.`)
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
