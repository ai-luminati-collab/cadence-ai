'use client'

import { useEffect, useRef, useState } from 'react'

/* eslint-disable @next/next/no-img-element */

/**
 * Marlow Coffee's sample Instagram carousel: seven 4:5 photo slides, swipe, arrows or dots.
 * Photos are from Unsplash, listed in public/sample/marlow/SOURCES.md.
 */

const IMG = '/sample/marlow/'
const TIPS = [
  { mistake: 'Keep it in the fridge.', fix: 'Beans soak up smells and damp in there. A dark, dry cupboard is better.', img: 'fridge', alt: 'An open fridge in a dark kitchen' },
  { mistake: 'Grind it a week ahead.', fix: 'Ground coffee goes flat within the hour. Grind just before you brew.', img: 'grind', alt: 'A hand pouring beans into a hand grinder' },
  { mistake: 'Pour on boiling water.', fix: 'It scorches the grounds. Let the kettle sit for 30 seconds first.', img: 'kettle', alt: 'A man pouring water from a kettle over a coffee filter' },
  { mistake: 'Store it in a clear jar.', fix: 'Light makes it stale. Keep it in the bag it came in, or a dark tin.', img: 'jar', alt: 'Glass jars of coffee beans on a shelf' },
  { mistake: 'Ignore the roast date.', fix: 'Most beans taste best one to four weeks after roasting. Check the bag.', img: 'roast', alt: 'A woman working at a coffee roaster' },
]
const COUNT = TIPS.length + 2

export function Carousel() {
  const track = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)

  useEffect(() => {
    const el = track.current
    if (!el) return
    const onScroll = () => setAt(Math.round(el.scrollLeft / el.clientWidth))
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  const go = (i: number) => {
    const el = track.current
    if (!el) return
    const n = Math.max(0, Math.min(COUNT - 1, i))
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left: n * el.clientWidth, behavior: smooth ? 'smooth' : 'auto' })
  }

  return (
    <article className="o-post o-ig" aria-label="Sample Instagram carousel">
      <header>
        <span className="o-ava" aria-hidden="true">M</span>
        <span>
          <b>Marlow Coffee</b>
          <small>Instagram carousel, day 3</small>
        </span>
      </header>

      <div className="ig-frame">
        <div
          ref={track}
          className="ig-track"
          tabIndex={0}
          role="group"
          aria-roledescription="carousel"
          aria-label={`Slide ${at + 1} of ${COUNT}`}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1) }
            if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1) }
          }}
        >
          <section className="ig-slide ig-cover" aria-label={`Slide 1 of ${COUNT}`}>
            <img className="ig-img" src={`${IMG}cover.jpg`} alt="Two hands holding a heap of roasted coffee beans" width={900} height={1125} />
            <div className="ig-top">
              <span>Marlow Coffee</span>
              <span>Swipe</span>
            </div>
            <div className="ig-card">
              <h4>Five ways to ruin a good bag of coffee.</h4>
              <p>And what to do instead.</p>
            </div>
          </section>

          {TIPS.map((t, i) => (
            <section key={t.mistake} className="ig-slide ig-tip" aria-label={`Slide ${i + 2} of ${COUNT}`}>
              <img className="ig-img" src={`${IMG}${t.img}.jpg`} alt={t.alt} width={900} height={1125} loading="lazy" />
              <div className="ig-top">
                <span>Mistake {i + 1} of 5</span>
                <span>{i + 2}/{COUNT}</span>
              </div>
              <div className="ig-card">
                <div className="ig-head">
                  <span className="ig-num" aria-hidden="true">{i + 1}</span>
                  <h4>{t.mistake}</h4>
                </div>
                <p>{t.fix}</p>
              </div>
            </section>
          ))}

          <section className="ig-slide ig-end" aria-label={`Slide ${COUNT} of ${COUNT}`}>
            <img className="ig-img" src={`${IMG}end.jpg`} alt="A woman holding a mug of coffee in morning light" width={900} height={1125} loading="lazy" />
            <div className="ig-top">
              <span>Marlow Coffee</span>
              <span>{COUNT}/{COUNT}</span>
            </div>
            <div className="ig-card">
              <h4>Save this for your next bag.</h4>
              <p>We roast every Tuesday and print the date on every bag.</p>
            </div>
          </section>
        </div>
      </div>

      <div className="ig-nav">
        <button type="button" className="ig-arrow ig-prev" aria-label="Previous slide" disabled={at === 0} onClick={() => go(at - 1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
        </button>
        <div className="ig-dots" aria-hidden="true">
          {Array.from({ length: COUNT }, (_, i) => (
            <span key={i} data-on={i === at} />
          ))}
        </div>
        <button type="button" className="ig-arrow ig-next" aria-label="Next slide" disabled={at === COUNT - 1} onClick={() => go(at + 1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
        </button>
      </div>
      <p className="ig-caption">
        <b>marlowcoffee</b> Most bad cups start at home, not at the roastery. Five easy fixes, in the order we see them.
      </p>
    </article>
  )
}
