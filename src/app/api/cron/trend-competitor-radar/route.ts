import { NextRequest, NextResponse } from 'next/server'
import { askExpertAgentPremium } from '@/lib/openai-agent'
import { NO_DASH_SYSTEM_RULE, sanitizeObjectNoDashes } from '@/lib/text-hygiene'

/**
 * 3-Day Automated Trend & Competitor Study Cron Route
 * Triggered every 3 days by Vercel Cron (0 8 * /3 * *) or manually from Schedules.
 */

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.get('authorization') || ''
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const sector = req.nextUrl.searchParams.get('sector') || 'B2B SaaS & Consumer Tech'
  const brand = req.nextUrl.searchParams.get('brand') || 'Active Workspace Brand'

  const prompt = `You are Cadence's 3-Day Automated Industry, Trend & Competitor Researcher scanning X, LinkedIn, Instagram/Meta, Reddit, and sector news for "${brand}" (${sector}).
${NO_DASH_SYSTEM_RULE}

Return ONLY raw JSON with 3 concrete, brand-actionable signals:
{
  "generatedAt": "${new Date().toISOString()}",
  "items": [
    {
      "id": "tr_1",
      "source": "X + Reddit",
      "tag": "Working Format",
      "headline": "Specific trend, launch, or competitor shift observed",
      "brandAngle": "Exact post angle tailored to ${brand}"
    }
  ]
}`

  const res = await askExpertAgentPremium(prompt, '')
  if (!res.success || !res.data) {
    return NextResponse.json({ ok: false, error: 'Trend radar temporarily unavailable.' }, { status: 503 })
  }

  try {
    const clean = res.data.replace(/```json/gi, '').replace(/```/g, '').trim()
    const start = clean.indexOf('{')
    const end = clean.lastIndexOf('}')
    const parsed = JSON.parse(start !== -1 && end > start ? clean.slice(start, end + 1) : clean)
    return NextResponse.json({ ok: true, data: sanitizeObjectNoDashes(parsed) })
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not parse radar payload.' }, { status: 500 })
  }
}
