import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { requireAuth } from '@/lib/api-auth'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

const BUCKET = 'brand-media'
const MAX_BYTES = 3 * 1024 * 1024 // 3 MB max font file
const SUPPORTED_MAGIC = /^(?:OTTO|ttcf|wOFF|wOF2|\x00\x01\x00\x00)/

/**
 * Authenticated font uploader (`/api/media/font`).
 * Stores a brand's licensed font file (.woff2, .woff, .ttf, .otf) in Supabase Storage `brand-media`.
 */
export const POST = withApiTelemetry('api/media/font', async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error) return auth.error

  try {
    const form = await req.formData()
    const file = form.get('file')
    const rawBrandId = String(form.get('brandId') || 'shared')
    const safeBrandId = rawBrandId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'shared'

    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Choose a font file first.' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: 'Font file must be under 3 MB.' }, { status: 400 })
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    if (!SUPPORTED_MAGIC.test(bytes.subarray(0, 4).toString('latin1'))) {
      return NextResponse.json(
        { ok: false, error: 'Upload a valid WOFF2, WOFF, TTF, or OTF font file.' },
        { status: 400 }
      )
    }

    const extMatch = /\.(woff2|woff|ttf|otf)$/i.exec(file.name)
    const ext = (extMatch?.[1] || 'woff2').toLowerCase()
    const contentType =
      ext === 'woff2'
        ? 'font/woff2'
        : ext === 'woff'
          ? 'font/woff'
          : ext === 'otf'
            ? 'font/otf'
            : 'font/ttf'
    const fontName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Custom Font'
    const safeUserId = (auth.user?.id || 'user').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36)
    const objectPath = `${safeUserId}/${safeBrandId}/fonts/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()

    if (supabaseUrl && serviceRoleKey) {
      const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      await admin.storage.createBucket(BUCKET, { public: true }).catch(() => {})
      const { error: upErr } = await admin.storage.from(BUCKET).upload(objectPath, bytes, {
        contentType,
        upsert: false,
      })
      if (!upErr) {
        const { data } = admin.storage.from(BUCKET).getPublicUrl(objectPath)
        if (data?.publicUrl) {
          return NextResponse.json({ ok: true, url: data.publicUrl, fontName, storage: 'supabase' })
        }
      }
    }

    const supabase = await createClient()
    const { error: userErr } = await supabase.storage.from(BUCKET).upload(objectPath, bytes, {
      contentType,
      upsert: false,
    })
    if (!userErr) {
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath)
      if (data?.publicUrl) {
        return NextResponse.json({ ok: true, url: data.publicUrl, fontName, storage: 'supabase' })
      }
    }

    const dataUrl = `data:${contentType};base64,${bytes.toString('base64')}`
    return NextResponse.json({ ok: true, url: dataUrl, fontName, storage: 'inline' })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Font upload failed.'
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
})
