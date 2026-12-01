import type { CSSProperties, ReactNode } from 'react'

/**
 * Blanc tiles: nine shapes, one square, quarter turns only. No gaps, no rounded corners, no
 * gradients, no shadows. Neighbouring tiles never share a background, and one tile is always blank.
 */

const C = {
  ink: '#1B1B1F',
  paper: '#FFF8EE',
  blue: '#2A3BFF',
  blush: '#FFD9E8',
  sun: '#FFC83D',
  tomato: '#FF5A36',
  vanilla: '#FFF3DC',
  pine: '#0F7B5A',
  mint: '#C9F2D5',
  pink: '#FF8FC7',
} as const

export type ColourName = keyof typeof C
export type ShapeName = 'bowl' | 'foot' | 'round' | 'arch' | 'wedge' | 'quarter' | 'half' | 'leaf' | 'dot'

const SHAPES: Record<ShapeName, (fg: string, bg: string) => ReactNode> = {
  bowl: (fg, bg) => (
    <>
      <rect x="0" y="0" width="76" height="200" fill={fg} />
      <circle cx="124" cy="124" r="76" fill={fg} />
      <rect x="40" y="48" width="84" height="152" fill={fg} />
      <circle cx="124" cy="124" r="28" fill={bg} />
    </>
  ),
  foot: (fg) => <path d="M24 0H100V94a30 30 0 0 0 30 30H200V200H130A106 106 0 0 1 24 94z" fill={fg} />,
  round: (fg, bg) => (
    <>
      <circle cx="100" cy="100" r="100" fill={fg} />
      <rect x="100" y="0" width="100" height="200" fill={fg} />
      <circle cx="100" cy="100" r="34" fill={bg} />
    </>
  ),
  arch: (fg) => <path d="M0 200V100a100 100 0 0 1 200 0V200h-70V100a30 30 0 0 0-60 0V200z" fill={fg} />,
  wedge: (fg) => <path d="M100 100L170.7 29.3A100 100 0 1 0 170.7 170.7z" fill={fg} />,
  quarter: (fg) => <path d="M0 200A200 200 0 0 1 200 0V200z" fill={fg} />,
  half: (fg) => <path d="M0 100a100 100 0 0 1 200 0z" fill={fg} />,
  leaf: (fg) => <path d="M0 200V100A100 100 0 0 1 100 0H200V100A100 100 0 0 1 100 200z" fill={fg} />,
  dot: (fg) => <circle cx="100" cy="100" r="62" fill={fg} />,
}

export const SHAPE_NAMES = Object.keys(SHAPES) as ShapeName[]

/** Background and shape colour, in the pairs the brand allows. */
export const COMBOS: Array<{ bg: ColourName; fg: ColourName }> = [
  { bg: 'blue', fg: 'blush' },
  { bg: 'sun', fg: 'ink' },
  { bg: 'tomato', fg: 'vanilla' },
  { bg: 'pine', fg: 'mint' },
  { bg: 'ink', fg: 'pink' },
  { bg: 'blush', fg: 'blue' },
  { bg: 'ink', fg: 'sun' },
  { bg: 'vanilla', fg: 'tomato' },
  { bg: 'mint', fg: 'pine' },
  { bg: 'pink', fg: 'ink' },
]

export interface TileSpec {
  shape: ShapeName
  bg: ColourName
  fg: ColourName
  turn: 0 | 1 | 2 | 3
}

export function Tile({ spec, className, style }: { spec: TileSpec; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 200 200" className={className} style={style} aria-hidden="true" focusable="false">
      <rect width="200.6" height="200.6" fill={C[spec.bg]} />
      <g transform={`rotate(${spec.turn * 90} 100 100)`}>{SHAPES[spec.shape](C[spec.fg], C[spec.bg])}</g>
    </svg>
  )
}

/** The blank tile: Paper with an Ink outline. */
export function BlankTile({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 200 200" className={className} style={style} aria-hidden="true" focusable="false">
      <rect width="200.6" height="200.6" fill={C.paper} />
      <rect x="14" y="14" width="172" height="172" fill="none" stroke={C.ink} strokeWidth="10" />
    </svg>
  )
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Tiles for a run of cells, always the same for the same seed. A tile never shares its background
 * with the cells before it at any of `reach` distances, so the rule holds at every column count.
 */
export function makeTiles(count: number, seed: number, reach: number[], blank: number[] = []): Array<TileSpec | null> {
  const next = rng(seed)
  const out: Array<TileSpec | null> = []
  for (let i = 0; i < count; i++) {
    if (blank.includes(i)) {
      out.push(null)
      continue
    }
    const taken = new Set(
      reach
        .map((d) => out[i - d])
        .filter((t): t is TileSpec => Boolean(t))
        .map((t) => t.bg)
    )
    const options = COMBOS.filter((c) => !taken.has(c.bg))
    const combo = options[Math.floor(next() * options.length)]
    const before = out[i - 1]
    const shapes = SHAPE_NAMES.filter((s) => !before || s !== before.shape)
    out.push({
      shape: shapes[Math.floor(next() * shapes.length)],
      bg: combo.bg,
      fg: combo.fg,
      turn: Math.floor(next() * 4) as 0 | 1 | 2 | 3,
    })
  }
  return out
}

/** Thirty tiles, one for each day of a month, with one left blank. Columns change with the screen. */
export function MonthTiles({ blank = 22, seed = 7 }: { blank?: number; seed?: number }) {
  const tiles = makeTiles(30, seed, [1, 6, 10, 15], [blank])
  return (
    <div className="s-month" aria-hidden="true">
      {tiles.map((t, i) => {
        const style = { '--c15': i % 15, '--c10': i % 10, '--c6': i % 6 } as CSSProperties
        return t ? (
          <Tile key={i} spec={t} className="s-tile" style={style} />
        ) : (
          <BlankTile key={i} className="s-tile s-blank" style={style} />
        )
      })}
    </div>
  )
}

/** A single row of tiles, for the edge of a section. */
export function TileStrip({ count = 12, seed = 3, blank }: { count?: number; seed?: number; blank?: number }) {
  const tiles = makeTiles(count, seed, [1], blank === undefined ? [] : [blank])
  return (
    <div className="s-strip" aria-hidden="true">
      {tiles.map((t, i) =>
        t ? <Tile key={i} spec={t} className="s-strip-tile" /> : <BlankTile key={i} className="s-strip-tile" />
      )}
    </div>
  )
}
