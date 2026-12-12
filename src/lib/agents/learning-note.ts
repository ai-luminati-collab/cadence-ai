import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import type { OwnerQuestion } from '@/lib/v1/contract'
import { updateBelief } from '@/actions/beliefs'
import { runAsSystem } from '@/lib/auth/system-context'
import { isMissingTable } from '@/lib/server/admin'
import { toOwnerQuestionRow, upsertBrainBelief } from '@/lib/ideas/engine'
import { cleanBlancText } from '@/lib/ideas/voice'
import { summarizeWeeklyEditSignal } from './learning'
import type { AgentItem } from './state'

const weekMs = 7 * 86_400_000

/**
 * Produces one weekly learning note (`kind: 'note'`, `source: 'learning'`) when edits happened,
 * combining daily owner-edit learning with weekly results learning, and wiring [Undo] to revertBelief/endBelief.
 */
export async function saveWeeklyLearningNote(
  admin: SupabaseClient,
  brand: BrandData,
  learningItems: AgentItem[],
  now: Date,
): Promise<OwnerQuestion | null> {
  const editSignal = summarizeWeeklyEditSignal(brand, now)
  const winnerItem = learningItems.find((item) => item.evidence?.result === 'winner')

  const brandRow = await admin.from('brands').select('created_by').eq('id', brand.id).maybeSingle()
  const ownerId = (brandRow.data?.created_by as string | undefined) ?? null

  // Save results winner as an active lesson belief even when no edits happened
  let winnerBeliefId: string | null = null
  if (winnerItem?.evidence) {
    const winnerBelief = await upsertBrainBelief(admin, brand.id, ownerId, {
      kind: 'lesson',
      polarity: 'do',
      statement: winnerItem.summary,
      status: 'active',
      origin: 'results',
      originKey: `weekly-result:${winnerItem.id}`,
      confidence: 0.8,
      evidence: [{ sourceType: 'result', sourceRef: winnerItem.postId, note: winnerItem.summary }],
    })
    winnerBeliefId = winnerBelief?.id ?? null
  }

  // Done-when #1: "one learning note, if edits happened"
  if (!editSignal) return null

  const weekCutoffIso = new Date(now.getTime() - weekMs).toISOString()
  const existingNote = await admin
    .from('owner_questions')
    .select('id')
    .eq('brand_id', brand.id)
    .eq('kind', 'note')
    .eq('source', 'learning')
    .gte('created_at', weekCutoffIso)
    .limit(1)

  if (existingNote.error) {
    if (isMissingTable(existingNote.error)) return null
    throw new Error("I couldn't check this week's learning note.")
  }
  if ((existingNote.data?.length ?? 0) > 0) return null

  const existingBelief = await admin
    .from('beliefs')
    .select('id, current_version, valid_to, status')
    .eq('brand_id', brand.id)
    .eq('origin_key', editSignal.originKey)
    .maybeSingle()

  let beliefId: string | null = null
  let mode: 'revert' | 'end' = 'end'
  let toVersion = 1

  if (!existingBelief.error && existingBelief.data?.id) {
    const curId = String(existingBelief.data.id)
    const curVer = Number(existingBelief.data.current_version ?? 1)
    if (ownerId) {
      const upd = await runAsSystem(admin, ownerId, () =>
        updateBelief(
          curId,
          { statement: editSignal.statement, status: 'active', validTo: null },
          'Weekly learning from owner edits',
        ),
      )
      if (upd.ok) {
        beliefId = upd.data.belief.id
        mode = 'revert'
        toVersion = curVer
      }
    }
    if (!beliefId) {
      beliefId = curId
      mode = curVer > 1 ? 'revert' : 'end'
      toVersion = Math.max(1, curVer)
    }
  } else {
    const created = await upsertBrainBelief(admin, brand.id, ownerId, {
      kind: editSignal.kind,
      polarity: editSignal.polarity,
      statement: editSignal.statement,
      status: 'active',
      origin: 'edit_pattern',
      originKey: editSignal.originKey,
      confidence: 0.85,
      evidence: [{ sourceType: 'edit', note: `Learned from ${editSignal.editCount} owner edit(s) this week` }],
    })
    beliefId = created?.id ?? null
    mode = 'end'
    toVersion = 1
  }

  const beliefIds = [beliefId, winnerBeliefId].filter((id): id is string => Boolean(id))
  const whyParts = [
    `From ${editSignal.editCount} ${editSignal.editCount === 1 ? 'edit' : 'edits'} you made this week.`,
  ]
  if (winnerItem) {
    whyParts.push(cleanBlancText(winnerItem.summary))
  }

  const note: OwnerQuestion = {
    id: crypto.randomUUID(),
    brandId: brand.id,
    postId: null,
    kind: 'note',
    source: 'learning',
    prompt: cleanBlancText(editSignal.prompt),
    why: cleanBlancText(whyParts.join(' ')),
    answers: [
      { label: 'Undo', value: 'undo' },
      { label: 'Keep it', value: 'keep' },
    ],
    multi: false,
    allowText: false,
    allowVoice: false,
    action: {
      undo: {
        beliefIds,
        mode,
        toVersion,
      },
    },
    status: 'open',
    createdAt: now.toISOString(),
  }

  const ins = await admin.from('owner_questions').insert(toOwnerQuestionRow(note))
  if (ins.error) {
    if (isMissingTable(ins.error)) return null
    throw new Error("I couldn't save this week's learning note.")
  }

  return note
}
