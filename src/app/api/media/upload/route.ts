import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireAuth } from '@/lib/api-auth'
import { createClient } from '@/lib/supabase/server'
import { checkBrandAccess } from '@/lib/server/brand-access'

export const runtime = 'nodejs'

const BUCKET = 'brand-media'
const MAX_BYTES = 6 * 1024 * 1024 // Legacy callers
const MAX_CHAT_BYTES = 4 * 1024 * 1024 // Leave room for multipart headers on Preview
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'])

/**
 * Authenticated media uploader (`/api/media/upload`).
 * Stores brand logos, reference screenshots, and post photos in Supabase Storage
 * and returns a lightweight public HTTPS URL so `brands.data` JSONB stays compact
 * and Instagram Graph API + fal.ai /edit receive fast public image URLs.
 */
export const POST = withApiTelemetry("api/media/upload", async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error) return auth.error

  let chatPhoto = false
  let chatBrandId: string | undefined
  try {
    const form = await req.formData()
    const file = form.get('file')
    const rawBrandId = String(form.get('brandId') || 'shared')
    chatPhoto = form.get('kind') === 'chat-photo' || rawBrandId.startsWith('brand_chat_')
    if (chatPhoto) {
      if (!/^brand_chat_[a-f0-9]+$/.test(rawBrandId)) return NextResponse.json({ error: 'Open your brand and try again.' }, { status: 400 })
      chatBrandId = rawBrandId
      const access = await checkBrandAccess(rawBrandId, 'edit')
      if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
    }
    const safeBrandId = rawBrandId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'shared'

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Missing image file.' }, { status: 400 })
    }
    if (!file.size || file.size > (chatPhoto ? MAX_CHAT_BYTES : MAX_BYTES)) {
      const error = !file.size ? 'That photo is empty. Choose another one.' : chatPhoto ? 'Choose a photo smaller than 4 MB.' : 'Image exceeds 6 MB limit.'
      return NextResponse.json({ ok: false, error }, { status: 400 })
    }
    if (!ALLOWED_TYPES.has(file.type) || (chatPhoto && file.type === 'image/svg+xml')) {
      return NextResponse.json({ ok: false, error: 'Unsupported image format.' }, { status: 400 })
    }

    const ext =
      file.type === 'image/png'
        ? 'png'
        : file.type === 'image/webp'
          ? 'webp'
          : file.type === 'image/svg+xml'
            ? 'svg'
            : 'jpg'
    const safeUserId = (auth.user?.id || 'user').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36)
    const objectPath = `${safeUserId}/${safeBrandId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
    const bytes = Buffer.from(await file.arrayBuffer())
    if (chatPhoto) {
      const valid = ext === 'jpg' ? bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : ext === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
      if (!valid) {
        console.warn('[chat/photo-upload]', { brandId: chatBrandId, stage: 'format', type: file.type, bytes: bytes.length })
        return NextResponse.json({ error: 'I couldn’t open that photo. Choose a JPEG, PNG or WebP.' }, { status: 400 })
      }
    }
    const uploadFailure = (stage: string, error: unknown) => {
      if (!chatPhoto) return
      const candidate = error as { status?: unknown; statusCode?: unknown } | null
      const status = Number(candidate?.statusCode ?? candidate?.status)
      console.warn('[chat/photo-upload]', { brandId: chatBrandId, stage, status: Number.isFinite(status) ? status : undefined })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

    if (supabaseUrl && serviceRoleKey) {
      const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      // Legacy standalone installs may create the bucket on their first upload.
      if (!chatPhoto) await admin.storage.createBucket(BUCKET, { public: true }).catch(() => {})
      const { error: upErr } = await admin.storage.from(BUCKET).upload(objectPath, bytes, {
        contentType: file.type,
        upsert: false,
      })
      if (!upErr) {
        const { data } = admin.storage.from(BUCKET).getPublicUrl(objectPath)
        if (data?.publicUrl) {
          return NextResponse.json({ ok: true, url: data.publicUrl, storage: 'supabase' })
        }
      }
      uploadFailure('storage-service', upErr)
    }

    // Fallback to authenticated user client if service role key is not configured
    const supabase = await createClient()
    const { error: userUpErr } = await supabase.storage.from(BUCKET).upload(objectPath, bytes, {
      contentType: file.type,
      upsert: false,
    })
    if (!userUpErr) {
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath)
      if (data?.publicUrl) {
        return NextResponse.json({ ok: true, url: data.publicUrl, storage: 'supabase' })
      }
    }

    uploadFailure('storage-session', userUpErr)
    return NextResponse.json(
      { ok: false, error: chatPhoto ? 'I couldn’t save that photo. Choose it again to retry.' : 'Storage bucket unavailable; falling back to compressed inline asset.' },
      { status: 503 }
    )
  } catch (err) {
    if (chatPhoto) console.warn('[chat/photo-upload]', { brandId: chatBrandId, stage: 'request' })
    const msg = chatPhoto ? 'I couldn’t save that photo. Choose it again to retry.' : err instanceof Error ? err.message : 'Media upload failed.'
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
})
