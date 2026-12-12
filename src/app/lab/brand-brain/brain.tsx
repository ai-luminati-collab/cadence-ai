'use client'

import dynamic from 'next/dynamic'
import Image from 'next/image'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowDownRight, ArrowRight, Check, Minus } from 'lucide-react'
import { marks, type Chapter, type Mark } from './brain-data'
import s from './brain.module.css'

const Particles = dynamic(() => import('./particles'), { ssr: false })
type View = 'orbit' | 'imprint' | 'stack'
const views = [
  { id: 'orbit', name: 'Orbit' }, { id: 'imprint', name: 'Imprint' }, { id: 'stack', name: 'Layers' },
] as const
const status: Record<Chapter['state'], string> = { checked: 'Checked', draft: 'To check', empty: 'Not started' }

const orbit = [[43, 12], [60, 11], [77, 20], [88, 37], [86, 57], [73, 74], [55, 85], [34, 83], [17, 70], [11, 48]]
const rank = (index: number) => String(index + 1).padStart(2, '0')

function MarkImage({ brand, className }: { brand: Mark; className?: string }) {
  if (!brand.image) return <span className={s.unmarked}>{brand.name}</span>
  return <Image className={className} src={brand.image} alt={brand.name + ' wordmark'} width={470} height={156} loading="eager" unoptimized />
}

export function BrandBrain({ examples = marks, initial = 'orbit', embedded = false, activeChapter, onChapter, fallback }: {
  examples?: Mark[]; initial?: View; embedded?: boolean; activeChapter?: number; onChapter?: (index: number) => void; fallback?: ReactNode
}) {
  const [view, setView] = useState<View>(initial)
  const [activeBrand, selectBrand] = useState(0)
  const [selection, choose] = useState(0)
  const selected = activeChapter ?? selection
  const [effects, setEffects] = useState(false)
  const [paint, setPaint] = useState(false)
  const brand = examples[activeBrand]
  const chapter = brand.chapters[selected] || brand.chapters[0]
  const checked = brand.chapters.filter(item => item.state === 'checked').length
  const known = brand.chapters.filter(item => item.state !== 'empty').length

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const constrained = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number })
    const update = () => {
      const canAnimate = CSS.supports('transform-style', 'preserve-3d') && !(motion.matches || constrained.connection?.saveData || /2g$/.test(constrained.connection?.effectiveType || '') ||
        constrained.deviceMemory !== undefined && constrained.deviceMemory < 4)
      setEffects(canAnimate)
    }
    const timer = window.setTimeout(() => { update(); setPaint(true) }, 300)
    motion.addEventListener('change', update)
    return () => { clearTimeout(timer); motion.removeEventListener('change', update) }
  }, [])

  function pickChapter(index: number, fromVisual = false) {
    choose(index)
    onChapter?.(index)
    if (!embedded && fromVisual && matchMedia('(max-width: 650px)').matches) {
      requestAnimationFrame(() => document.getElementById('brain-section-detail')?.scrollIntoView({ block: 'nearest' }))
    }
  }

  const chapterButton = (item: Chapter, index: number, className: string, style?: CSSProperties) => (
    <button className={className} key={item.title} type="button" style={style}
      aria-pressed={index === selected} aria-label={item.title + ', ' + status[item.state]}
      data-state={item.state} onClick={() => pickChapter(index, true)}>
      <span aria-hidden>{rank(index)}</span><span className={s.visuallyHidden}>{item.title}</span>
    </button>
  )

  if (embedded && paint && !effects) return <>{fallback}</>
  return <div className={embedded ? s.compact : s.root}>
    {!embedded && <><header className={s.head}>
      <div>
        <span className={s.eyebrow}>Brand Kit preview</span>
        <h1>What Blanc knows</h1>
        <p>Open a section to see what’s checked.</p>
      </div>
      {examples.length > 1 && <label className={s.brandChoice}>Business
        <select value={activeBrand} onChange={event => { selectBrand(Number(event.target.value)); choose(0) }}>
          {examples.map((item, i) => <option value={i} key={item.name}>{item.name}</option>)}
        </select>
      </label>}
    </header>
    <div className={s.views} aria-label="Brand Kit views">
      {views.map(tab => <button key={tab.id} type="button" aria-pressed={view === tab.id} onClick={() => setView(tab.id)}>{tab.name}</button>)}
    </div>
    </>}
    <div className={embedded ? undefined : s.workspace}>
      <section className={s.board} aria-label={views.find(tab => tab.id === view)?.name + ' Brand Kit visualization'}>
        <div className={s.boardMeta}>
          <span>{brand.name}</span>
          <span>{checked} checked <span aria-hidden>·</span> {known} filled</span>
        </div>
        <div className={s.stage} data-view={view} data-motion={effects} data-light={brand.light || false}>
          {view === 'orbit' && <>
            <div className={s.orbit} aria-hidden /><div className={s.crossOrbit} aria-hidden />
            <div className={s.anchor}><MarkImage brand={brand} className={s.mark} /></div>
            {brand.chapters.map((item, i) => chapterButton(item, i, s.node, { left: orbit[i][0] + '%', top: orbit[i][1] + '%' }))}
          </>}
          {view === 'imprint' && <>
            <div className={s.imprint}>
              <MarkImage brand={brand} className={s.mark} />
              {paint && effects && brand.image && <Particles key={brand.image} url={brand.image} checked={checked} />}
            </div>
            <div className={s.keys}>{brand.chapters.map((item, i) => chapterButton(item, i, s.key))}</div>
          </>}
          {view === 'stack' && <>
            <div className={s.plates} aria-label="Brand Kit sections">
              {brand.chapters.map((item, i) => chapterButton(item, i, s.plate, { '--step': i } as CSSProperties))}
            </div>
            <div className={s.stackMark}><MarkImage brand={brand} className={s.mark} /></div>
          </>}
        </div>
        <div className={s.boardFoot}>
          <span><Check aria-hidden size={14} /> Checked</span>
          <span><span className={s.half} aria-hidden /> To check</span>
          <span><Minus aria-hidden size={14} /> Not started</span>
        </div>
      </section>
      {!embedded && <aside className={s.aside} aria-label="Brand Kit sections">
        <nav className={s.chapters} aria-label="Select a section">
          {brand.chapters.map((item, i) => <button type="button" key={item.title} aria-pressed={selected === i} onClick={() => choose(i)}>
            <span className={s.itemNumber}>{rank(i)}</span><span>{item.title}</span>
            <span className={s.visuallyHidden}>{status[item.state]}</span>
            {selected === i ? <ArrowDownRight aria-hidden size={16} /> : <span className={s.state} data-state={item.state} aria-hidden />}
          </button>)}
        </nav>
        <section id="brain-section-detail" className={s.detail} aria-live="polite">
          <span>{status[chapter.state]}</span>
          <h2>{chapter.title}</h2>
          <p>{chapter.detail}</p>
          {chapter.source && <a href={chapter.source} target="_blank" rel="noreferrer">Open source <ArrowRight aria-hidden size={15} /></a>}
        </section>
      </aside>}
    </div>
  </div>
}
