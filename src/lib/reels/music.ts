import { z } from 'zod'
import type { ReelMusic } from './types'

const httpsUrl = z.url({ protocol: /^https$/ })
const musicSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(120),
  creator: z.string().min(1).max(120),
  url: httpsUrl,
  source: httpsUrl,
  license: z.literal('CC0-1.0'),
  licenseUrl: z.literal('https://creativecommons.org/publicdomain/zero/1.0/'),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
})

const librarySource = 'https://wsos.app/media/music/'
const starterTracks: ReelMusic[] = [
  { id: 'slow-tide', title: 'Slow Tide', creator: 'WSOS Team', url: librarySource + 'slow-tide.m4a',
    source: 'https://wsos.app/music/slow-tide', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sha256: 'eda78d3821e76caf08c5831bff9a3ac8bd308b65ea1febbd21b16804960669e0' },
  { id: 'night-garden-nocturne', title: 'Night Garden Nocturne', creator: 'WSOS Team', url: librarySource + 'night-garden-nocturne.m4a',
    source: 'https://wsos.app/music/night-garden-nocturne', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sha256: '21e2d241f007357cbb5228572e1aed9447dd9af5587727af504fd8a2841d1673' },
]

export function musicLibrary(raw = process.env.BLANC_REEL_MUSIC_LIBRARY): ReelMusic[] {
  try {
    const tracks: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(tracks)) return []
    return tracks.slice(0, 30).flatMap(track => {
      const result = musicSchema.safeParse(track)
      return result.success ? [result.data] : []
    })
  } catch {
    return []
  }
}

export function reelMusic(id?: string, library = availableReelMusic()): ReelMusic | undefined {
  if (!id) return
  const track = library.find(track => track.id === id)
  const result = musicSchema.safeParse(track)
  if (!result.success) throw new Error('Choose a library track with a commercial-use licence record.')
  return result.data
}

export function availableReelMusic(): ReelMusic[] {
  return [...starterTracks, ...musicLibrary().filter(track => !starterTracks.some(starter => starter.id === track.id))]
}
