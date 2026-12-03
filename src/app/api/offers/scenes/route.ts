import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { imageProfile } from '@/lib/image-profile'
import { z } from 'zod'
import type { BrandData } from '@/stores/brand'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { approvedOfferScenes, readOffers, referenceKey, type Offer } from '@/lib/offers/catalog'
import { generateOfferScene, saveSuggestedDetails } from '@/lib/offers/scenes'
import { offerOnPost } from '@/lib/offers/checks'

export const maxDuration = 300
const payload = z.object({ brandId: z.string().min(1), offerId: z.string().optional(), postId: z.string().optional(),
  action: z.enum(['details', 'generate', 'approve', 'library']), sceneId: z.string().optional(), prompt: z.string().max(600).default(''),
  placement: z.enum(['worn', 'held', 'in use', 'in a setting']).default('in a setting'), refresh: z.boolean().optional() })
const error = (message: string, status = 422) => Response.json({ error: message }, { status })

export const POST = withApiTelemetry("api/offers/scenes", async function POST(req: Request) {
  const input = payload.safeParse(await req.json().catch(() => null))
  if (!input.success) return error('Choose an offer or draft first.', 400)
  const { brandId, postId, offerId, action, sceneId, refresh, prompt, placement } = input.data
  const access = await checkBrandAccess(brandId, 'edit')
  if (!access.ok || !access.userId) return error('Sign in with edit access to the brand.', 403)
  const row = await getAdmin()?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  const doc = row?.data?.data as BrandData | undefined
  const info = doc?.brandInfo
  const offers = readOffers(info)
  const post = doc?.calendar?.find(post => post.id === postId)
  const offer = postId ? post && offerOnPost(offers, post) : offers.find(offer => offer.id === offerId)
  const variantId = post?.offerSelection?.variantId
  if (!info || !offer?.confirmedAt || offer.removedAt) return error('Confirm this Offer card first.', 404)
  const reference = referenceKey(offer, variantId)
  if (action === 'library') return Response.json({ scenes: approvedOfferScenes(offer, variantId) })
  try {
    if (action === 'details') return Response.json({ details: await saveSuggestedDetails(brandId, offer) })
    const generated = action === 'generate' ? await generateOfferScene({ brandId, brandName: info.name, industry: info.industry, offer, variantId, placement, prompt, refresh,
      imageProfile: imageProfile(info, doc?.visualKit), post: post ? { topic: post.topic + (prompt ? '\n' + prompt : ''),
        caption: post.outerCaption, headline: post.innerCopyHeadline, slides: post.carouselSlides, platform: post.platform, format: post.format } : undefined }) : undefined
    let savedScene = generated?.scene
    let changed = false
    const saved = await updateBrandDocument(brandId, live => {
      changed = false
      if (!live.brandInfo) return null
      const liveOffers = readOffers(live.brandInfo)
      const current = liveOffers.find(item => item.id === offer.id)
      if (!current || referenceKey(current, variantId) !== reference || !current.detailListConfirmed) return null
      const candidate = (current.scenes || []).find(scene => scene.id === sceneId && scene.referenceKey === reference && scene.variantId === variantId)
      if (action === 'approve' && candidate) savedScene = { ...candidate, approvedAt: candidate.approvedAt || new Date().toISOString() }
      if (!savedScene) return null
      const selected = savedScene
      const patched: Offer = { ...current, scenes: [...(current.scenes || []).filter(scene => scene.id !== selected.id), selected].slice(-30),
        sceneChecks: [...current.sceneChecks || [], ...generated?.checks || []].slice(-120) }
      changed = true
      return { ...live, brandInfo: { ...live.brandInfo, offers: liveOffers.map(item => item.id === offer.id ? patched : item) } }
    })
    if (!saved || !changed || !savedScene) return error('The card changed or that scene is unavailable. Open the offer again.', 409)
    return Response.json({ scene: savedScene })
  } catch (err) {
    const message = err instanceof Error ? err.message : ''
    return error(/^(?:Confirm the product details|Add |Card changed|Image reading is unavailable)/.test(message) ? message : 'The scene or product details could not be checked. Try a real photo.')
  }
})
