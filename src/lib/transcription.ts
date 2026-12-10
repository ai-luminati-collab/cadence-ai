import OpenAI from 'openai'

export function transcribeAudio(file: File, timestamps: true): Promise<OpenAI.Audio.TranscriptionVerbose>
export function transcribeAudio(file: File, timestamps?: false): Promise<OpenAI.Audio.Transcription>
export async function transcribeAudio(file: File, timestamps = false) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('Transcription is unavailable.')
  const client = new OpenAI({ apiKey, maxRetries: 0, timeout: 25_000 })
  if (timestamps) {
    return client.audio.transcriptions.create({
      model: 'whisper-1',
      file,
      response_format: 'verbose_json',
      temperature: 0,
      timestamp_granularities: ['segment'],
    })
  }
  return client.audio.transcriptions.create({ model: 'whisper-1', file })
}
