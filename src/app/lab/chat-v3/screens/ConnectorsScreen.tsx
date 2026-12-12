'use client'

import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Link2,
  MessageCircle,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
  Unlink,
} from 'lucide-react'
import type { ConnectorCardDetail, ConnectorsScreenProps } from './types'
import s from './screens.module.css'

function badgeStatusFor(state: string): string {
  if (state === 'available' || state === 'direct' || state === 'connected') return 'connected'
  if (state === 'share_only' || state === 'public_only') return 'share_only'
  if (state === 'private_only') return 'private_only'
  if (state === 'needs_fix' || state === 'disconnected') return 'needs_fix'
  return 'not_connected'
}

export default function ConnectorsScreen({
  brand,
  connectors: initialConnectors,
  deleteBrandInfo,
  onConnect,
  onSkipConnect,
  onFix,
  onUpdateHandle,
  onShareHandoff,
  onDisconnect,
  onDeleteBrand,
  onAskAbout,
}: ConnectorsScreenProps) {
  const [connectors, setConnectors] = useState<ConnectorCardDetail[]>(initialConnectors)
  const [cardReceipts, setCardReceipts] = useState<Record<string, string>>({})
  const [editingHandleId, setEditingHandleId] = useState<string | null>(null)
  const [handleDraft, setHandleDraft] = useState('')
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null)
  const [shareLinks, setShareLinks] = useState<Record<string, string>>({})
  const [sharedHandoffs, setSharedHandoffs] = useState<Record<string, boolean>>({})
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // KX06 Delete brand
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleteBrandNameInput, setDeleteBrandNameInput] = useState('')
  const [deleteSubmitted, setDeleteSubmitted] = useState(false)

  function handleSaveHandle(event: FormEvent<HTMLFormElement>, connectorId: string) {
    event.preventDefault()
    const trimmed = handleDraft.trim()
    if (!trimmed) return
    setConnectors((prev) => prev.map((c) => (c.id === connectorId ? { ...c, handle: trimmed } : c)))
    onUpdateHandle(connectorId, trimmed)
    setEditingHandleId(null)
    setCardReceipts((prev) => ({ ...prev, [connectorId]: `Saved profile handle as ${trimmed}.` }))
  }

  function handleConnectClick(conn: ConnectorCardDetail) {
    setConnectors((prev) =>
      prev.map((c) =>
        c.id === conn.id
          ? {
              ...c,
              readStatus: 'connected',
              postStatus: c.platform === 'instagram' ? 'share_only' : c.postStatus === 'private_only' ? 'private_only' : 'direct',
              canConnect: false,
              canDisconnect: true,
              needsFixReason: undefined,
              affectedPostsCount: 0,
              capabilities: {
                ...c.capabilities,
                readNumbers: { state: 'available', label: 'Connected & verified' },
                directPublish:
                  c.platform === 'instagram'
                    ? c.capabilities.directPublish
                    : c.postStatus === 'private_only'
                      ? c.capabilities.directPublish
                      : { state: 'available', label: 'Direct posting active' },
              },
            }
          : c,
      ),
    )
    onConnect(conn.id)
    setCardReceipts((prev) => ({
      ...prev,
      [conn.id]: `Verified ${conn.label} for ${brand.name}. Future eligible slots will use this capability.`,
    }))
  }

  function handleFixClick(conn: ConnectorCardDetail, resolution: 'reconnect' | 'switch_to_share' | 'check_platform') {
    onFix(conn.id, resolution)
    if (resolution === 'reconnect') {
      handleConnectClick(conn)
      setCardReceipts((prev) => ({
        ...prev,
        [conn.id]: `Reconnected ${conn.label}. Eligible scheduled posts will retry cleanly.`,
      }))
    } else if (resolution === 'switch_to_share') {
      setConnectors((prev) =>
        prev.map((c) =>
          c.id === conn.id
            ? {
                ...c,
                postStatus: 'share_only',
                needsFixReason: undefined,
                capabilities: {
                  ...c.capabilities,
                  directPublish: { state: 'share_only', label: 'Switched to Ready to share' },
                },
              }
            : c,
        ),
      )
      setCardReceipts((prev) => ({
        ...prev,
        [conn.id]: `Moved affected ${conn.label} posts to Ready to share. Other channels proceed normally.`,
      }))
    } else {
      setCardReceipts((prev) => ({
        ...prev,
        [conn.id]: `Checked ${conn.label} before resending: last post was not published, so no duplicate will occur.`,
      }))
    }
  }

  function handleConfirmDisconnect(conn: ConnectorCardDetail) {
    setConnectors((prev) =>
      prev.map((c) =>
        c.id === conn.id
          ? {
              ...c,
              readStatus: 'disconnected',
              postStatus: 'share_only',
              canConnect: true,
              canDisconnect: false,
              capabilities: {
                ...c.capabilities,
                readNumbers: { state: 'unavailable', label: 'Disconnected' },
                directPublish: { state: 'share_only', label: 'Fallback: Ready to share' },
              },
            }
          : c,
      ),
    )
    setConfirmDisconnectId(null)
    onDisconnect(conn.id)
    setCardReceipts((prev) => ({
      ...prev,
      [conn.id]: `Disconnected ${conn.label}. Scheduled posts moved to Ready to share and historical snapshots stayed saved.`,
    }))
  }

  async function copySnippet(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {}
    setCopiedId(id)
  }

  const brokenCount = connectors.filter((c) => c.postStatus === 'needs_fix').length

  return (
    <div>
      <div className={s.pageHeader}>
        <div className={s.nameplate}>
          <span className={s.eyebrow}>
            <span className={s.node} data-tone={brokenCount > 0 ? 'red' : 'green'} aria-hidden="true" />
            Connectors & permissions · {brand.name}
          </span>
          <h1 className={s.h1}>What Blanc can read, post, or share</h1>
          <p className={s.lead}>
            Every channel states its real capability—reading numbers, direct posting, private upload, or one-tap sharing—with zero surprises.
          </p>
        </div>
        <button
          type="button"
          className={s.askButton}
          onClick={() => onAskAbout({ section: 'Connectors', itemId: 'connectors_overview', label: 'Channel permissions' })}
        >
          <MessageCircle size={14} aria-hidden="true" /> Ask what access allows
        </button>
      </div>

      {/* KX01–KX05 Connector cards */}
      <div className={s.connectorGrid}>
        {connectors.map((conn) => {
          const isNeedsFix = conn.postStatus === 'needs_fix'
          const isDisconnecting = confirmDisconnectId === conn.id
          const isEditingHandle = editingHandleId === conn.id

          return (
            <section
              key={conn.id}
              className={s.section}
              data-tone={isNeedsFix ? 'alert' : conn.isShareOnly ? 'softBlue' : undefined}
              aria-labelledby={`conn-heading-${conn.id}`}
            >
              <div className={s.sectionHeader}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h2 id={`conn-heading-${conn.id}`} className={s.h2}>{conn.label}</h2>
                    <span className={s.badge} data-status={badgeStatusFor(conn.postStatus)}>
                      {conn.postStatus === 'direct'
                        ? 'Direct posting'
                        : conn.postStatus === 'share_only'
                          ? 'Share-only'
                          : conn.postStatus === 'private_only'
                            ? 'Private / trial upload'
                            : conn.postStatus === 'needs_fix'
                              ? 'Needs fix'
                              : 'Not connected'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                    <span className={s.meta}>{conn.handle} · {conn.lastChecked}</span>
                    {!isEditingHandle && (
                      <button
                        type="button"
                        className={s.linkBtn}
                        style={{ minHeight: 28, fontSize: 12 }}
                        aria-label={`Edit handle for ${conn.label}`}
                        onClick={() => {
                          setEditingHandleId(conn.id)
                          setHandleDraft(conn.handle)
                        }}
                      >
                        <Edit3 size={12} aria-hidden="true" /> Edit handle
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className={s.askButton}
                  aria-label={`Ask about this: ${conn.label}`}
                  onClick={() => onAskAbout({ section: 'Connector', itemId: conn.id, label: conn.label })}
                >
                  <MessageCircle size={14} aria-hidden="true" /> Ask
                </button>
              </div>

              {isEditingHandle && (
                <form className={s.inlineForm} style={{ marginTop: 0 }} onSubmit={(e) => handleSaveHandle(e, conn.id)}>
                  <div className={s.field}>
                    <label htmlFor={`handle-input-${conn.id}`}>Account handle or location name</label>
                    <input
                      id={`handle-input-${conn.id}`}
                      className={s.input}
                      required
                      value={handleDraft}
                      onChange={(e) => setHandleDraft(e.target.value)}
                    />
                  </div>
                  <div className={s.actionRow}>
                    <button type="submit" className={s.primaryBtn}>Save handle</button>
                    <button type="button" className={s.secondaryBtn} onClick={() => setEditingHandleId(null)}>Cancel</button>
                  </div>
                </form>
              )}

              {/* Separate honest capability matrix (KX01) */}
              <div className={s.capRow}>
                <div className={s.capCell}>
                  <span className={s.capLabel}>Read numbers</span>
                  <span className={s.badge} data-status={badgeStatusFor(conn.capabilities.readNumbers.state)}>
                    {conn.capabilities.readNumbers.label}
                  </span>
                </div>
                <div className={s.capCell}>
                  <span className={s.capLabel}>Publish</span>
                  <span className={s.badge} data-status={badgeStatusFor(conn.capabilities.directPublish.state)}>
                    {conn.capabilities.directPublish.label}
                  </span>
                </div>
                <div className={s.capCell}>
                  <span className={s.capLabel}>Manual share</span>
                  <span className={s.badge} data-status={conn.capabilities.manualShare.state === 'available' ? 'share_only' : 'not_connected'}>
                    {conn.capabilities.manualShare.label}
                  </span>
                </div>
              </div>

              <p style={{ margin: '6px 0 4px', fontSize: 14 }}>{conn.readDetail}</p>
              <p style={{ margin: '0 0 6px', fontSize: 14 }}>{conn.postDetail}</p>

              {conn.limitationNote && (
                <p className={s.meta} style={{ margin: '6px 0' }}>
                  <AlertTriangle size={12} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
                  {conn.limitationNote}
                </p>
              )}

              {/* KX03 Fix alert + affected posts */}
              {isNeedsFix && conn.needsFixReason && (
                <div className={s.receipt} data-tone="alert" role="alert" style={{ marginBottom: 10 }}>
                  <div className={s.receiptText}>
                    <strong>Connection needs a quick fix</strong>
                    <span>{conn.needsFixReason}</span>
                    {conn.affectedPostTitles && conn.affectedPostTitles.length > 0 && (
                      <span className={s.meta}>
                        Affected posts ({conn.affectedPostsCount}): {conn.affectedPostTitles.join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* KX04 WhatsApp / Share-only handoff preview */}
              {conn.shareHandoffPreview && (
                <div style={{ padding: '10px 12px', background: 'var(--white)', borderLeft: '3px solid var(--blue)', margin: '10px 0' }}>
                  <strong style={{ fontSize: 13 }}>Ready handoff: {conn.shareHandoffPreview.readyPostTitle}</strong>
                  <p style={{ margin: '4px 0 6px', fontSize: 13 }}>{conn.shareHandoffPreview.captionSnippet}</p>
                  <ol style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 12, color: 'var(--quiet)' }}>
                    {conn.shareHandoffPreview.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <div className={s.actionRow} style={{ marginTop: 4 }}>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                      onClick={() => copySnippet(conn.id, conn.shareHandoffPreview!.captionSnippet)}
                    >
                      <Copy size={13} aria-hidden="true" /> {copiedId === conn.id ? 'Caption copied' : 'Copy caption'}
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                      onClick={() => setCardReceipts((p) => ({ ...p, [conn.id]: 'Downloaded finished WhatsApp Status image.' }))}
                    >
                      <Download size={13} aria-hidden="true" /> Download image
                    </button>
                  </div>

                  <div className={s.field} style={{ marginTop: 8 }}>
                    <label htmlFor={`share-link-${conn.id}`}>Optional link after sharing</label>
                    <input
                      id={`share-link-${conn.id}`}
                      className={s.input}
                      value={shareLinks[conn.id] ?? ''}
                      onChange={(e) => setShareLinks((p) => ({ ...p, [conn.id]: e.target.value }))}
                      placeholder="Optional link or leave blank"
                    />
                  </div>
                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      onClick={() => {
                        setSharedHandoffs((p) => ({ ...p, [conn.id]: true }))
                        onShareHandoff(conn.id, shareLinks[conn.id]?.trim() || undefined)
                        setCardReceipts((p) => ({
                          ...p,
                          [conn.id]: 'Confirmed shared by you. Reminder cleared for today’s slot.',
                        }))
                      }}
                    >
                      <Share2 size={14} aria-hidden="true" /> {sharedHandoffs[conn.id] ? 'Shared (confirmed)' : 'Share & mark done'}
                    </button>
                  </div>
                </div>
              )}

              {/* Expected permissions when connecting (KX02) */}
              {conn.canConnect && !isNeedsFix && conn.expectedPermissions.length > 0 && (
                <p className={s.meta} style={{ margin: '6px 0' }}>
                  <strong>Permissions requested:</strong> {conn.expectedPermissions.join(' · ')}
                </p>
              )}

              {/* Action buttons: Fix / Connect / Skip / Disconnect */}
              <div className={s.actionRow}>
                {isNeedsFix && (
                  <>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      aria-label={`Reconnect ${conn.label}`}
                      onClick={() => handleFixClick(conn, 'reconnect')}
                    >
                      <RefreshCw size={14} aria-hidden="true" /> Reconnect {conn.label}
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      aria-label={`Switch ${conn.label} posts to Share`}
                      onClick={() => handleFixClick(conn, 'switch_to_share')}
                    >
                      Switch affected posts to Share
                    </button>
                    <button
                      type="button"
                      className={s.linkBtn}
                      onClick={() => handleFixClick(conn, 'check_platform')}
                    >
                      Check platform before resending
                    </button>
                  </>
                )}

                {conn.canConnect && !isNeedsFix && (
                  <>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      aria-label={`Connect ${conn.label}`}
                      onClick={() => handleConnectClick(conn)}
                    >
                      <Link2 size={14} aria-hidden="true" /> Connect {conn.label}
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      aria-label={`Skip connecting ${conn.label}`}
                      onClick={() => {
                        onSkipConnect(conn.id)
                        setCardReceipts((p) => ({
                          ...p,
                          [conn.id]: `Skipped ${conn.label} for now. You can use manual sharing or connect anytime.`,
                        }))
                      }}
                    >
                      Skip for now
                    </button>
                  </>
                )}

                {conn.canDisconnect && !isDisconnecting && (
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    aria-label={`Disconnect ${conn.label}`}
                    onClick={() => setConfirmDisconnectId(conn.id)}
                  >
                    <Unlink size={14} aria-hidden="true" /> Disconnect
                  </button>
                )}
              </div>

              {/* KX05 Disconnect confirmation with consequences */}
              {isDisconnecting && (
                <div className={s.inlineForm}>
                  <strong style={{ color: 'var(--red)' }}>What happens if you disconnect {conn.label}:</strong>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                    {conn.disconnectConsequences.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.dangerBtn}
                      aria-label={`Confirm disconnect ${conn.label}`}
                      onClick={() => handleConfirmDisconnect(conn)}
                    >
                      <Unlink size={14} aria-hidden="true" /> Confirm disconnect
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      onClick={() => setConfirmDisconnectId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {cardReceipts[conn.id] && (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>Done</strong>
                    <span>{cardReceipts[conn.id]}</span>
                  </div>
                </div>
              )}
            </section>
          )
        })}
      </div>

      {/* KX06 Delete brand & data rights */}
      <section
        className={s.section}
        data-tone="alert"
        style={{ marginTop: 20 }}
        aria-labelledby="conn-delete-brand-heading"
      >
        <div className={s.sectionHeader}>
          <div className={s.sectionTitleGroup}>
            <ShieldAlert size={20} aria-hidden="true" style={{ color: 'var(--red)' }} />
            <div>
              <h2 id="conn-delete-brand-heading" className={s.h2}>Delete brand & data rights</h2>
              <span className={s.meta}>
                {deleteBrandInfo.authorityNote} · {deleteBrandInfo.scheduledPostsCount} scheduled posts · {deleteBrandInfo.connectedCount} active connections
              </span>
            </div>
          </div>
          <button
            type="button"
            className={s.askButton}
            aria-label="Ask about this: Delete brand"
            onClick={() => onAskAbout({ section: 'Data rights', itemId: brand.id, label: `Delete ${brand.name}` })}
          >
            <MessageCircle size={14} aria-hidden="true" /> Ask about data rights
          </button>
        </div>

        <ul style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 14 }}>
          {deleteBrandInfo.consequences.map((line) => (
            <li key={line} style={{ marginBottom: 4 }}>{line}</li>
          ))}
        </ul>

        {deleteSubmitted ? (
          <div className={s.receipt} data-tone="vanilla" role="status">
            <div className={s.receiptText}>
              <strong>Deletion requested for {brand.name}</strong>
              <span>
                Internal scheduling stopped immediately and connection tokens are being revoked. Already-published posts remain on external platforms.
              </span>
            </div>
            <button
              type="button"
              className={s.secondaryBtn}
              onClick={() => {
                setDeleteSubmitted(false)
                setShowDeleteConfirm(false)
                setDeleteBrandNameInput('')
              }}
            >
              Reset preview state
            </button>
          </div>
        ) : showDeleteConfirm ? (
          <form
            className={s.inlineForm}
            onSubmit={(e) => {
              e.preventDefault()
              setDeleteSubmitted(true)
              onDeleteBrand(brand.id)
            }}
          >
            <div className={s.field} style={{ maxWidth: 420 }}>
              <label htmlFor="delete-brand-confirm-input">
                Type <strong>{brand.name}</strong> to confirm deletion
              </label>
              <input
                id="delete-brand-confirm-input"
                className={s.input}
                value={deleteBrandNameInput}
                onChange={(e) => setDeleteBrandNameInput(e.target.value)}
                placeholder={brand.name}
              />
            </div>
            <div className={s.actionRow}>
              <button
                type="submit"
                className={s.dangerBtn}
                disabled={deleteBrandNameInput.trim().toLowerCase() !== brand.name.toLowerCase()}
              >
                <Trash2 size={14} aria-hidden="true" /> Permanently delete {brand.name}
              </button>
              <button
                type="button"
                className={s.secondaryBtn}
                onClick={() => {
                  setShowDeleteConfirm(false)
                  setDeleteBrandNameInput('')
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className={s.actionRow}>
            <button
              type="button"
              className={s.dangerBtn}
              disabled={!deleteBrandInfo.isOwnerAuthorized}
              onClick={() => setShowDeleteConfirm(true)}
            >
              <Trash2 size={14} aria-hidden="true" /> Delete {brand.name}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
