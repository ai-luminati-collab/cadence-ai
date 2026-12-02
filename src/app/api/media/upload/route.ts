import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireAuth } from '@/lib/api-auth'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const BUCKET = 'brand-media'
const MAX_BYTES = 6 * 1024 * 1024 // 6 MB max per image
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

  try {
    const form = await req.formData()
    const file = form.get('file')
    const rawBrandId = String(form.get('brandId') || 'shared')
    const safeBrandId = rawBrandId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'shared'

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Missing image file.' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: 'Image exceeds 6 MB limit.' }, { status: 400 })
    }
    if (!ALLOWED_TYPES.has(file.type)) {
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

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

    if (supabaseUrl && serviceRoleKey) {
      const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      // Ensure bucket exists on first upload
      await admin.storage.createBucket(BUCKET, { public: true }).catch(() => {})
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

    return NextResponse.json(
      { ok: false, error: 'Storage bucket unavailable; falling back to compressed inline asset.' },
      { status: 503 }
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Media upload failed.'
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
})
