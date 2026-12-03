import type { BrandInfo, BrandVisualKit } from '@/stores/brand'

export type PictureLayout = 'top-left' | 'bottom-band' | 'split' | 'big-number' | 'quote'
export type Placement = { layout: PictureLayout; textSpace: string }
export interface ImageProfile {
  palette: { background: string; accent: string; ink: string }
  font: string
  logos: string[]
  feel: string
  people: string
  settings: string
  avoid: string
  lessons: string[]
  history: string[]
  learnedThrough?: string
}

export function imageProfile(info: Partial<BrandInfo>, kit?: BrandVisualKit | null, patterns = ''): ImageProfile {
  const old = info.imageProfile
  const colours = (kit?.palette?.length ? kit.palette : [info.primaryColorHex, info.secondaryColorHex, ...info.additionalColors || []])
    .filter((x): x is string => !!x && /^#([a-f0-9]{3}|[a-f0-9]{6})$/i.test(x))
    .map(x => x.length === 4 ? '#' + [...x.slice(1)].map(c => c + c).join('') : x)
  const field = (name: string) => patterns.split('; ').find(x => x.startsWith(name + ': '))?.slice(name.length + 2)
  return {
    ...old,
    palette: {
      background: colours[0] || old?.palette.background || '#17212d',
      accent: colours[1] || old?.palette.accent || '#ffc979',
      ink: colours[2] || old?.palette.ink || '#fffaf1',
    },
    font: kit?.font || info.headingFont || old?.font || 'Arial',
    logos: kit ? (kit.logoDataUrl ? [kit.logoDataUrl] : []) : old?.logos || [],
    feel: patterns || kit?.externalBrief || old?.feel || info.visualDirective || '',
    people: field('people') || old?.people || 'Only when the action needs someone',
    settings: field('setting') || old?.settings || info.industry || '',
    avoid: field('avoid') || old?.avoid || 'Stock poses, invented packaging and screen text',
    history: old?.history || [], lessons: old?.lessons || [],
  }
}

// Describe the files without leaking addresses or putting base64 into the model context.
export function describeProfile(profile?: ImageProfile) {
  return profile ? JSON.stringify({ ...profile, logos: profile.logos.length, feel: profile.feel.slice(0, 900) }) : ''
}
