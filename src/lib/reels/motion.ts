import type { Offer, OfferPhoto } from '@/lib/offers/catalog'
import { checkImage, compareSceneDetails } from '@/lib/offers/scenes'
import type { ReelMotionAttempt } from './types'

const kling = 'fal-ai/kling-video/v3/pro/image-to-video'
const veo = 'fal-ai/veo3.1/fast/image-to-video'
export const motionModels = [kling, veo] as const
export type MotionModel = typeof motionModels[number]

export function motionRequest(model: MotionModel, image: string, details: Offer['detailList'], fix?: string) {
  const prompt = `One locked product shot with a very gentle camera movement. Preserve the exact product, packaging, scale, shape, colors, logos and label spelling from the start frame. No new objects, cuts, graphics, words or sound. Required product details: ${JSON.stringify(details)}.${fix ? ` Correct this observed error: ${fix}` : ''}`
  return model === kling ? { start_image_url: image, prompt, duration: '5', generate_audio: false }
    : { image_url: image, prompt, duration: '4s', aspect_ratio: '9:16', resolution: '720p', generate_audio: false }
}

export async function checkedMotion<T>(args: {
  offer: Offer; refs: OfferPhoto[]; image: string; first?: MotionModel; vision?: typeof checkImage
  generate: (model: MotionModel, body: ReturnType<typeof motionRequest>) => Promise<T>
  sample: (clip: T, attempt: number) => Promise<Array<{ index: number; seconds: number; image: string }>>
  record?: (attempt: ReelMotionAttempt) => Promise<void>
}): Promise<{ clip?: T; attempts: ReelMotionAttempt[] }> {
  const attempts: ReelMotionAttempt[] = []
  if (!args.offer.detailListConfirmed || !args.offer.detailList.length || !args.refs.length) return { attempts }
  const first = args.first ?? kling
  let fix: string | undefined
  for (const model of [first, first === kling ? veo : kling] as const) {
    const attempt: ReelMotionAttempt = { model, frames: [] }
    let accepted: T | undefined
    try {
      const clip = await args.generate(model, motionRequest(model, args.image, args.offer.detailList, fix))
      const frames = await args.sample(clip, attempts.length + 1)
      if (frames.length < 5 || new Set(frames.map(frame => frame.index)).size !== frames.length)
        throw new Error('Video frames could not all be checked.')
      attempt.frames = await Promise.all(frames.map(async frame => {
        const issue = !frame.image ? 'The text in this frame could not be checked.' : await (args.vision || checkImage)(args.offer, args.refs, frame.image)
          .then(verdict => compareSceneDetails(args.offer.detailList, verdict))
          .catch(() => 'This frame could not be checked.')
        return { frame: frame.index, atSeconds: frame.seconds, passed: !issue, ...(issue ? { issue } : {}) }
      }))
      fix = attempt.frames.find(frame => !frame.passed)?.issue
      if (!fix) accepted = clip
    } catch {
      fix = 'The video or its frames could not be checked.'
      attempt.issue = fix
    }
    attempts.push(attempt)
    await args.record?.(attempt)
    if (accepted !== undefined) return { clip: accepted, attempts }
  }
  return { attempts }
}
