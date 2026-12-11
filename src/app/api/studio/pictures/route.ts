import { z } from 'zod'
import type { BrandData } from '@/stores/brand'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { usesPostPicture } from '@/lib/post-design'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { finishSavedPostPictures } from '@/lib/server/store-post-pictures'
import { calendarPostFromRow, getPostRow } from '@/lib/posts'

export const runtime = 'nodejs'
export const maxDuration = 300
const params = z.object({ brandId: z.string().min(1).max(160), postId: z.string().min(1).max(160), direction: z.string().trim().max(800).optional() })
const fail = (status: number, error: string) => Response.json({ error }, { status })

export const POST = withApiTelemetry('api/studio/pictures', async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
    return fail(403, 'Open Studio to prepare this picture.')
  }
  const input = params.safeParse(await request.json().catch(() => null))
  if (!input.success) return fail(400, 'Choose a brand and a post.')
  const { brandId, postId } = input.data
  const edit = await checkBrandAccess(brandId, 'edit')
  const access = edit.ok && edit.userId ? edit : await checkBrandAccess(brandId, 'publish')
  if (!access.ok || !access.userId) return fail(403, 'You need edit or publish access to prepare this picture.')
  const admin = getAdmin()
  if (!admin) return fail(503, 'Picture storage is unavailable. Try again.')
  const row = await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  const found = row.data?.data as BrandData | undefined
  const postLookup = await getPostRow(brandId, postId, admin)
  const post = postLookup.row ? calendarPostFromRow(postLookup.row) : found?.calendar?.find(candidate => candidate.id === postId)
  if (!found || !post) return fail(404, 'Save this draft before preparing its pictures.')
  const brand = { ...found, id: brandId }
  if (!usesPostPicture(post, brand.brandInfo?.industry)) return fail(409, 'This post does not need a still picture.')
  try {
    return Response.json(await finishSavedPostPictures(admin, brand, post, input.data.direction))
  } catch (error) {
    const issue = error instanceof Error ? error.message : ''
    return fail(422, /^(Add a real photo|This post changed|The selected product)/.test(issue)
      ? issue : 'The picture is still waiting to be finished. Try again.')
  }
})
