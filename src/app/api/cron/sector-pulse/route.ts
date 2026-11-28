import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'
import { SECTOR_CARTRIDGES, type SectorKey, type SectorPulse } from '@/lib/sector-cartridges'
import { z } from 'zod'

export const maxDuration = 300

const PulseSchema = z.object({
  risingFormats: z.array(z.string()).min(1).max(6),
  saturatedAngles: z.array(z.string()).min(1).max(6),
  culturalHooks: z.array(z.string()).min(1).max(6),
  summary: z.string().min(10).max(600),
})

const ACTIVE_SECTORS: SectorKey[] = [
  'd2c_fnb',
  'd2c_beauty_fashion',
  'b2b_saas',
  'fintech_bfsi',
  'real_estate_local',
  'health_wellness',
]

/**
 * Shared Weekly Sector Pulse Cron
 * Runs once per week (Mondays 4AM UTC) to keep each vertical cartridge
 * refreshed with live rising formats, saturated clichés, and cultural hooks.
 * Shared across ALL brands in each sector so per-user research cost stays minimal.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  const authHeader = req.headers.get('authorization')
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const openaiKey = process.env.OPENAI_API_KEY
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!openaiKey || !supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: 'Missing required server env vars' }, { status: 500 })
  }

  const openai = new OpenAI({ apiKey: openaiKey })
  const supabase = createClient(supabaseUrl, serviceKey)

  const results: Record<string, 'updated' | 'failed'> = {}

  for (const key of ACTIVE_SECTORS) {
    const cartridge = SECTOR_CARTRIDGES[key]
    try {
      const response = await openai.responses.create({
        model: 'gpt-5.4-mini',
        tools: [{ type: 'web_search_preview' }],
        input: `You are a sharp social media trend analyst for the "${cartridge.label}" vertical (covering both India and Global markets).
Search what social content formats, hooks, and cultural moments are working right now in ${cartridge.label} on Instagram, LinkedIn, and X — and what clichés have become completely saturated.

Return ONLY valid JSON:
{
  "risingFormats": ["3-5 concrete content formats performing well right now"],
  "saturatedAngles": ["3-5 overused clichés audiences are ignoring right now"],
  "culturalHooks": ["3-5 timely cultural or behavioral hooks brands can use this week"],
  "summary": "2-3 sentence sharp briefing for a Creative Director"
}`,
      })

      const raw = (response.output_text || '').replace(/```json|```/g, '').trim()
      const parsed = PulseSchema.safeParse(JSON.parse(raw))
      if (!parsed.success) {
        results[key] = 'failed'
        continue
      }

      const pulse: SectorPulse = {
        sectorKey: key,
        updatedAt: new Date().toISOString(),
        ...parsed.data,
      }

      const { error } = await supabase
        .from('sector_pulse_cache')
        .upsert({ sector_key: key, pulse, updated_at: pulse.updatedAt }, { onConflict: 'sector_key' })

      results[key] = error ? 'failed' : 'updated'
    } catch (err) {
      console.error(`Sector pulse failed for ${key}:`, err instanceof Error ? err.message : err)
      results[key] = 'failed'
    }
  }

  return NextResponse.json({ ok: true, results, timestamp: new Date().toISOString() })
}
