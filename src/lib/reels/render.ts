import * as opentypeModule from 'opentype.js'
import type { Font } from 'opentype.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import type { ReelCue } from './types'

const exec = promisify(execFile)
const jobDeadline = new AsyncLocalStorage<number>()
const fps = 30
const canvas = '1080:1920'
const minute = 60_000
export const MAX_REEL_BYTES = 24_000_000
export const MAX_CLIP_BYTES = 35_000_000
const renderBudgetMs = 80_000

type Stream = { codec_type: string; codec_name?: string; width?: number; height?: number; nb_read_frames?: string }
type Probe = { format: { duration: string }; streams: Stream[] }

function executable(tool: 'ffmpeg' | 'ffprobe') {
  return tool === 'ffmpeg' ? join(process.cwd(), 'node_modules/ffmpeg-static/ffmpeg')
    : process.platform === 'linux' ? join(process.cwd(), 'node_modules/ffprobe-static/bin/linux/x64/ffprobe') : 'ffprobe'
}

async function tool(command: 'ffmpeg' | 'ffprobe', args: string[], dir: string, timeout = minute) {
  const deadline = jobDeadline.getStore()
  const remaining = deadline ? deadline - Date.now() : timeout
  try {
    return await exec(executable(command), args, { cwd: dir, timeout: Math.max(1, Math.min(timeout, remaining)), killSignal: 'SIGKILL', maxBuffer: 2_000_000 })
  } catch (error) {
    // Keep the last lines of the tool's own error output for operators. It holds codec and filter messages, never customer text.
    const detail = String((error as { stderr?: unknown })?.stderr || (error as Error)?.message || '').split('\n').filter(Boolean).slice(-4).join(' | ').slice(0, 600)
    console.error(`[reels] ${command} failed: ${detail}`)
    throw new Error('BLANC could not process the video or audio file.')
  }
}

const ff = (dir: string, args: string[], timeout?: number) =>
  tool('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'info', '-filter_threads', '1', '-filter_complex_threads', '1', '-y', ...args], dir, timeout)
const input = (file: string) => ['-protocol_whitelist', 'file,pipe', '-threads', '2', '-i', file]
const video = ['-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-level', '4.1', '-pix_fmt', 'yuv420p',
  '-threads', '2', '-crf', '22', '-maxrate', '4800k', '-bufsize', '9600k']
const audio = ['-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2']
const silent = ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000']
const fit = `scale=${canvas}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${canvas}:(ow-iw)/2:(oh-ih)/2:color=0x121212,setsar=1,fps=${fps}`

export async function withReelFiles<T>(run: (dir: string) => Promise<T>, deadline = Date.now() + 270_000): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'blanc-reel-'))
  try {
    return await jobDeadline.run(deadline, () => run(dir))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function inspectVideo(dir: string, file: string, countFrames = false) {
  const { stdout } = await tool('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe',
    ...(countFrames ? ['-count_frames'] : []), '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,nb_read_frames',
    '-of', 'json', file], dir, 20_000)
  const info = JSON.parse(stdout) as Probe
  const visual = info.streams.find(stream => stream.codec_type === 'video')
  const sound = info.streams.find(stream => stream.codec_type === 'audio')
  const duration = Number(info.format.duration)
  if (!visual || !Number.isFinite(duration) || duration <= 0 || !visual.width || !visual.height ||
      Math.max(visual.width, visual.height) > 4096) throw new Error('Choose a supported video clip up to 4K.')
  return { visual, sound, duration, frames: Number(visual.nb_read_frames) || 0 }
}

type Range = [start: number, end: number]
function keepRanges(log: string, length: number): Range[] {
  const gaps: Range[] = []
  for (const [open, close] of [['silence_start:', 'silence_end:'], ['black_start:', 'black_end:'], ['freeze_start:', 'freeze_end:']]) {
    let start: number | undefined
    const markers = new RegExp(`(${open}|${close})\\s*(-?[\\d.]+)`, 'g')
    for (const match of log.matchAll(markers)) {
      if (match[1] === open) start = Math.max(0, Number(match[2]))
      else if (start !== undefined) { gaps.push([start, Math.min(length, Number(match[2]))]); start = undefined }
    }
    if (start !== undefined) gaps.push([start, length])
  }
  let cursor = 0
  const keep: Range[] = []
  for (const [start, end] of gaps.sort((a, b) => a[0] - b[0])) {
    if (start - cursor >= 0.35) keep.push([cursor, start])
    cursor = Math.max(cursor, end)
  }
  if (length - cursor >= 0.35) keep.push([cursor, length])
  return keep
}

export async function prepareOwnerClips(dir: string, clips: Buffer[]) {
  const deadline = Date.now() + renderBudgetMs
  const parts: string[] = []
  let seconds = 0
  let inputSeconds = 0
  let hasSpeechAudio = false
  for (const [index, clip] of clips.entries()) {
    if (clip.length > MAX_CLIP_BYTES || clip.toString('ascii', 4, 8) !== 'ftyp') throw new Error('Choose a phone MP4 or MOV clip under 35 MB.')
    const file = `owner-${index}.mp4`
    await writeFile(join(dir, file), clip)
    const { duration, sound } = await inspectVideo(dir, file)
    inputSeconds += duration
    if (inputSeconds > 120) throw new Error('Choose no more than two minutes of original footage.')
    const { stderr } = await ff(dir, [...input(file), '-vf', 'fps=8,scale=256:-2,blackdetect=d=0.45:pix_th=0.10,freezedetect=n=-60dB:d=1.25',
      ...(sound ? ['-af', 'silencedetect=noise=-38dB:d=0.65'] : []), '-f', 'null', '-'], Math.max(1, deadline - Date.now()))
    let ranges = keepRanges(stderr, duration)
    // Keep silent footage if the clip has no spoken material and its video has motion.
    if (!ranges.length && sound) {
      ranges = keepRanges(stderr.split('\n').filter(line => !line.includes('silence')).join('\n'), duration)
    } else if (ranges.length && sound) {
      hasSpeechAudio = true
    }
    for (const [start, end] of ranges) {
      if (seconds >= 29.95 || parts.length >= 24) break
      const length = Math.min(end - start, 30 - seconds)
      const part = `clip-${parts.length}.mp4`
      await ff(dir, ['-ss', start.toFixed(3), ...input(file), ...(!sound ? silent : []), '-t', length.toFixed(3),
        '-map', '0:v:0', '-map', sound ? '0:a:0' : '1:a:0',
        '-vf', `scale='min(iw,1280)':-2,deshake=rx=16:ry=16,eq=contrast=1.015:saturation=1.025,${fit}`,
        '-af', 'apad', ...video, ...audio, '-map_metadata', '-1', part], Math.max(1, deadline - Date.now()))
      parts.push(part)
      seconds += length
    }
    if (seconds >= 29.95) break
  }
  if (seconds < 7 || !parts.length) throw new Error('Upload at least seven seconds of usable footage.')
  await sequence(dir, parts, 'owner-cut.mp4')
  if (hasSpeechAudio) await ff(dir, [...input('owner-cut.mp4'), '-vn', '-ac', '1', '-ar', '16000', 'owner.wav'], 12_000)
  return { file: 'owner-cut.mp4', seconds, audio: hasSpeechAudio ? await readFile(join(dir, 'owner.wav')) : undefined }
}

async function sequence(dir: string, files: string[], output: string) {
  await writeFile(join(dir, 'sequence.txt'), files.map(file => `file '${file}'`).join('\n'))
  await ff(dir, ['-f', 'concat', '-safe', '1', ...input('sequence.txt'), '-c', 'copy', output], 12_000)
}

async function templatePortrait(bytes: Buffer, brandColor?: string) {
  const source = sharp(bytes, { limitInputPixels: 40_000_000 }).rotate()
  const background = brandColor && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(brandColor)
    ? sharp({ create: { width: 1080, height: 1920, channels: 3, background: brandColor } })
    : sharp(await source.clone().resize(270, 480, { fit: 'cover' }).flatten({ background: '#363636' })
      .blur(15).linear(0.48, 12).jpeg().toBuffer()).resize(1080, 1920)
  const backdrop = await background.png().toBuffer()
  const foreground = await source.resize(1044, 1836, { fit: 'inside' }).png().toBuffer()
  return sharp(backdrop).composite([{ input: foreground, gravity: 'centre' }]).jpeg({ quality: 94 }).toBuffer()
}

export async function makeTemplate(dir: string, photos: Buffer[], motion?: Buffer, duration = 15, brandColor?: string) {
  if (!photos.length || photos.length > 6 || duration < 7 || duration > 30) throw new Error('Choose usable photos for the reel.')
  const inputs: string[] = []
  const filters: string[] = []
  const turns: string[] = []
  let motionSeconds = 0
  if (motion) {
    await writeFile(join(dir, 'motion.mp4'), motion)
    const info = await inspectVideo(dir, 'motion.mp4')
    if (info.duration < 3 || info.duration > 6.10) throw new Error('The motion insert must run for three to six seconds.')
    motionSeconds = Math.min(info.duration, 6)
  }
  const motionFrames = Math.round(motionSeconds * fps)
  const totalFrames = Math.round(duration * fps) - motionFrames
  for (const [index, photo] of photos.entries()) {
    const file = `photo-${index}.jpg`
    const frames = Math.floor(totalFrames * (index + 1) / photos.length) - Math.floor(totalFrames * index / photos.length)
    await writeFile(join(dir, file), await templatePortrait(photo, brandColor))
    inputs.push(...input(file))
    filters.push(`[${index}:v]scale=2160:3840,zoompan=z='1+0.02*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${frames}:s=1080x1920:fps=30,setsar=1,format=yuv420p[p${index}]`)
    turns.push(`[p${index}]`)
  }
  if (motion) {
    inputs.push(...input('motion.mp4'))
    filters.push(`[${photos.length}:v]${fit},trim=end_frame=${motionFrames},setpts=PTS-STARTPTS,format=yuv420p[m]`)
    turns.splice(photos.length > 1 ? 1 : 0, 0, '[m]')
  }
  filters.push(`${turns.join('')}concat=n=${turns.length}:v=1:a=0[v]`)
  await ff(dir, [...inputs, ...silent, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', `${photos.length + Number(Boolean(motion))}:a`,
    '-t', String(duration), ...video, ...audio, '-map_metadata', '-1', 'template.mp4'], renderBudgetMs)
  return 'template.mp4'
}

const font = join(process.cwd(), 'src/lib/reels/fonts/NotoSans.ttf')

// Captions are drawn here as images and overlaid, because the Linux ffmpeg build used on servers has no drawtext filter.
// Text becomes vector paths from the bundled font, so no system fonts are needed and output stays deterministic.
// The bundler sees the ES build (named exports); plain Node sees the CommonJS build (a default export).
const opentypeApi = ((opentypeModule as unknown as { default?: typeof opentypeModule }).default ?? opentypeModule) as typeof opentypeModule
let captionFont: Font | undefined
async function captionImage(lines: string[], fontsize: number) {
  captionFont ??= opentypeApi.parse(new Uint8Array(await readFile(font)).buffer)
  const pad = 19
  const scale = fontsize / captionFont.unitsPerEm
  const ascent = Math.round(captionFont.ascender * scale)
  const descent = Math.round(-captionFont.descender * scale)
  const lineHeight = ascent + descent + 7
  const widths = lines.map(line => Math.ceil(captionFont!.getAdvanceWidth(line, fontsize)))
  const width = Math.max(1, ...widths) + pad * 2
  const height = lineHeight * lines.length - 7 + pad * 2
  const paths = lines.map((line, index) => captionFont!.getPath(line, pad, pad + ascent + index * lineHeight, fontsize).toPathData(2)).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#000" fill-opacity="0.72"/><path d="${paths}" fill="#fff"/></svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

export async function finishReel(dir: string, file: string, coverPhoto: Buffer,
  layers: { hook: string; subtitles: ReelCue[]; cards: ReelCue[] }, music?: Buffer, brandColor?: string) {
  const original = await inspectVideo(dir, file)
  const duration = Math.min(original.duration, 30)
  const text = [
    { text: layers.hook, start: 0, end: 1.5, lane: 'hook' },
    ...layers.cards.map(cue => ({ ...cue, lane: 'card' })),
    ...layers.subtitles.map(cue => ({ ...cue, lane: 'caption' })),
  ].filter(cue => cue.text.trim() && cue.start < duration)
  const overlays: Array<{ file: string; y: string; start: number; end: number }> = []
  for (const [index, cue] of text.entries()) {
    const maxLine = cue.lane === 'hook' ? 22 : cue.lane === 'card' ? 33 : 27
    const lines = cue.text.trim().split('\n').flatMap(line => {
      const wrapped: string[] = []
      let rest = Array.from(line)
      while (rest.length > maxLine) {
        const space = rest.slice(0, maxLine + 1).lastIndexOf(' ')
        const split = space > maxLine / 2 ? space : maxLine
        wrapped.push(rest.slice(0, split).join(''))
        rest = rest.slice(split)
        if (rest[0] === ' ') rest.shift()
      }
      return [...wrapped, rest.join('')]
    })
    const baseSize = cue.lane === 'hook' ? 64 : cue.lane === 'card' ? 42 : 50
    const widest = Math.max(1, ...lines.map(line => Array.from(line).length))
    const fontsize = Math.min(baseSize, Math.floor(820 / widest), Math.max(12, Math.floor(260 / lines.length) - 7))
    const name = `caption-${index}.png`
    await writeFile(join(dir, name), await captionImage(lines, fontsize))
    // Same placement as the earlier drawtext layout, with the 19px box padding included in the image.
    const y = cue.lane === 'hook' ? '196' : cue.lane === 'card' ? 'min(1301,1594-h)' : 'min(1431,1594-h)'
    overlays.push({ file: name, y, start: cue.start, end: cue.end })
  }
  if (music) await writeFile(join(dir, 'music'), music)
  const imageStart = music ? 2 : 1
  const graph: string[] = []
  let last = '0:v:0'
  overlays.forEach((item, index) => {
    const out = `v${index}`
    graph.push(`[${last}][${imageStart + index}:v]overlay=x=(1020-w)/2:y='${item.y}':eof_action=repeat:enable='gte(t,${item.start.toFixed(3)})*lt(t,${item.end.toFixed(3)})'[${out}]`)
    last = out
  })
  if (music) graph.push('[1:a:0]volume=0.10[music];[0:a:0][music]amix=inputs=2:duration=first:normalize=0[a]')
  await ff(dir, [...input(file), ...(music ? ['-stream_loop', '-1', ...input('music')] : []),
    ...overlays.flatMap(item => input(item.file)),
    ...(graph.length ? ['-filter_complex', graph.join(';')] : []),
    '-map', overlays.length ? `[${last}]` : '0:v:0', '-map', music ? '[a]' : '0:a:0', '-t', String(duration),
    ...video, ...audio, '-movflags', '+faststart', '-map_metadata', '-1', '-map_chapters', '-1', 'reel.mp4'], renderBudgetMs)
  const info = await inspectVideo(dir, 'reel.mp4')
  const bytes = await readFile(join(dir, 'reel.mp4'))
  if (info.visual.width !== 1080 || info.visual.height !== 1920 || info.visual.codec_name !== 'h264' || info.sound?.codec_name !== 'aac' ||
      info.duration < 7 || info.duration > 30.05 || bytes.length > MAX_REEL_BYTES) throw new Error('The reel did not meet the publishing video limits.')
  return { bytes, cover: await templatePortrait(coverPhoto, brandColor), duration: info.duration }
}

export async function sampleReelFrames(dir: string, file: string, prefix: string, count = 5) {
  const { duration, frames } = await inspectVideo(dir, file, true)
  if (frames < count) throw new Error('There are too few frames to check the clip.')
  const indices = Array.from({ length: count }, (_, index) => Math.round(index * (frames - 1) / (count - 1)))
  await ff(dir, [...input(file), '-vf', `select='${indices.map(index => `eq(n,${index})`).join('+')}',scale='min(iw,900)':-2`,
    '-fps_mode', 'vfr', '-q:v', '2', `${prefix}-%02d.jpg`], 20_000)
  const files = (await readdir(dir)).filter(name => name.startsWith(prefix + '-') && name.endsWith('.jpg')).sort()
  if (files.length !== count) throw new Error('Some video frames could not be checked.')
  return Promise.all(files.map(async (frame, index) => ({
    index: index + 1, seconds: +((indices[index] / (frames - 1)) * duration).toFixed(3),
    bytes: await readFile(join(dir, frame)),
  })))
}
