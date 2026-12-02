import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { transcribeAudio } from '@/lib/transcription'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export const POST = withApiTelemetry("api/transcribe", async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error) return auth.error

  try {
    const { audio } = await req.json()

    if (!audio) {
      return NextResponse.json({ error: 'No audio data provided' }, { status: 400 })
    }

    // Convert base64 to buffer
    const audioBuffer = Buffer.from(audio, 'base64')

    // Create a File-like object for the OpenAI API
    const audioFile = new File([audioBuffer], 'voice_note.webm', { type: 'audio/webm' })

    const transcription = await transcribeAudio(audioFile)

    return NextResponse.json({ text: transcription.text })
  } catch {
    return NextResponse.json(
      { error: 'Transcription failed' },
      { status: 500 }
    )
  }
})
