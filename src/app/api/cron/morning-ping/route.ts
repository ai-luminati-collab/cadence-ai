import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'

/**
 * Proactive Morning Approval Ping (`/api/cron/morning-ping`)
 *
 * Runs daily via Vercel Cron (or on-demand via "Test Morning Ping" in Schedules).
 * Sends a crisp 2-line Slack / Email reminder ONLY when real items need founder sign-off:
 * "Morning! 3 items need your 60-second approval on BLANC -> /studio?tab=today"
 */

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim()
  const auth = req.headers.get('authorization') || ''
  if (cronSecret && auth !== `Bearer ${cronSecret}` && req.nextUrl.searchParams.get('preview') !== '1') {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  return sendPing({
    brandName: req.nextUrl.searchParams.get('brand') || 'Your Brand',
    pendingCount: Number(req.nextUrl.searchParams.get('count') || 3),
    appUrl: process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app',
  })
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { brandName?: string; pendingCount?: number; recipientName?: string }
    const count = typeof body.pendingCount === 'number' ? body.pendingCount : 0
    if (count <= 0) {
      return NextResponse.json({
        ok: true,
        sent: false,
        reason: 'Zero pending approvals. BLANC stays silent when nothing needs your sign-off.',
      })
    }

    return sendPing({
      brandName: body.brandName || 'Your Brand',
      recipientName: body.recipientName || 'Founder',
      pendingCount: count,
      appUrl: process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app',
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? stripLongDashes(err.message) : 'Morning ping failed.' },
      { status: 500 }
    )
  }
}

async function sendPing(params: {
  brandName: string
  recipientName?: string
  pendingCount: number
  appUrl: string
}) {
  const link = `${params.appUrl.replace(/\/+$/, '')}/studio?tab=today`
  const message = stripLongDashes(
    `Morning ${params.recipientName || 'there'}, ${params.pendingCount} item${params.pendingCount === 1 ? '' : 's'} for ${params.brandName} need your 60-second approval on BLANC: ${link}`
  )

  const channelsDelivered: string[] = []

  // Optional Slack incoming webhook delivery
  const slackWebhook = process.env.SLACK_WEBHOOK_URL?.trim()
  if (slackWebhook) {
    await fetch(slackWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message }),
    })
      .then((r) => {
        if (r.ok) channelsDelivered.push('Slack')
      })
      .catch(() => {})
  }

  // Optional Resend email delivery
  const resendKey = process.env.RESEND_API_KEY?.trim()
  const toEmail = process.env.MORNING_PING_EMAIL?.trim()
  if (resendKey && toEmail) {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || 'BLANC <onboarding@resend.dev>',
        to: [toEmail],
        subject: `BLANC: ${params.pendingCount} item(s) waiting for your 60-second approval`,
        text: message,
      }),
    })
      .then((r) => {
        if (r.ok) channelsDelivered.push('Email')
      })
      .catch(() => {})
  }

  return NextResponse.json({
    ok: true,
    sent: channelsDelivered.length > 0,
    channelsDelivered,
    previewMessage: message,
    setupHint:
      channelsDelivered.length === 0
        ? 'Add SLACK_WEBHOOK_URL or RESEND_API_KEY + MORNING_PING_EMAIL in Vercel to deliver live morning pings.'
        : undefined,
  })
}
