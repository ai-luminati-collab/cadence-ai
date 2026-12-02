'use client'

import { useEffect, useRef } from 'react'

/**
 * Living shapes. The nine Blanc shapes as soft, lit forms that drift, morph into each other and turn
 * in quarter turns. They lean away from the pointer, and every key typed into the website box
 * (a "blanc:key" window event) changes one of them. Draws one still frame for reduced motion, stops
 * when off screen, and leaves the plain background if WebGL is missing.
 */

const N = 9

type Vec3 = [number, number, number]
const hex = (h: string): Vec3 => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
]
const PAIRS: Array<[Vec3, Vec3]> = [
  ['#2A3BFF', '#FF8FC7'],
  ['#FFC83D', '#FF5A36'],
  ['#FF5A36', '#FF8FC7'],
  ['#0F7B5A', '#C9F2D5'],
  ['#FF8FC7', '#FFD9E8'],
  ['#2A3BFF', '#6C7BFF'],
  ['#C9F2D5', '#FFC83D'],
  ['#FFC83D', '#FFF3DC'],
  ['#FF8FC7', '#2A3BFF'],
].map(([a, b]) => [hex(a), hex(b)])

/** half width, half height, corner radii (top right, bottom right, top left, bottom left), hole, notch, mouth */
type Form = [number, number, number, number, number, number, number, number, number]
const S = 0.44
const X = -1.9
const FORMS: Form[] = [
  [0.84, 0.84, 0.84, 0.84, 0.84, 0.84, X, X, 0],
  [1, 1, S, S, 1, 1, 0.34, X, 0],
  [1, 1, 1, S, 1, S, X, 0.3, 0],
  [1, 1, 1, 1, 1, 1, X, X, 1],
  [1, 1, S, S, 1, S, X, X, 0],
  [1, 1, S, 1, 1, S, X, X, 0],
  [1, 0.6, 0.6, S, 0.6, S, X, X, 0],
  [1, 1, 1, 1, S, 1, 0.3, X, 0],
  [1, 0.5, 0.5, 0.5, 0.5, 0.5, X, X, 0],
]

/** x, y as a share of the canvas; size as a share of its width; which form it starts as */
type Place = [number, number, number, number]
const LAYOUTS: Record<'hero' | 'heroNarrow' | 'panel' | 'panelNarrow' | 'band' | 'bandNarrow', Place[]> = {
  hero: [
    [0.79, 0.285, 0.084, 1],
    [0.95, 0.215, 0.052, 5],
    [0.94, 0.53, 0.078, 2],
    [0.75, 0.6, 0.058, 3],
    [0.865, 0.79, 0.08, 7],
    [0.64, 0.855, 0.062, 4],
    [0.47, 0.895, 0.046, 0],
    [0.285, 0.875, 0.052, 5],
    [0.085, 0.885, 0.062, 2],
  ],
  heroNarrow: [
    [0.2, 0.28, 0.17, 1],
    [0.56, 0.2, 0.13, 5],
    [0.88, 0.3, 0.16, 2],
    [0.4, 0.62, 0.13, 3],
    [0.76, 0.72, 0.17, 7],
    [0.08, 0.78, 0.15, 4],
    [0.46, 0.98, 0.11, 0],
    [0.98, 0.99, 0.12, 5],
    [0.24, 1.08, 0.1, 8],
  ],
  panel: [
    [0.28, 0.52, 0.17, 1],
    [0.64, 0.46, 0.13, 5],
    [0.9, 0.58, 0.17, 2],
    [0.48, 0.74, 0.12, 3],
    [0.78, 0.84, 0.17, 7],
    [0.12, 0.82, 0.15, 4],
    [0.4, 0.97, 0.12, 0],
    [1, 0.98, 0.12, 5],
    [0.62, 1.04, 0.1, 8],
  ],
  panelNarrow: [
    [0.16, 0.72, 0.1, 1],
    [0.39, 0.82, 0.075, 5],
    [0.62, 0.7, 0.1, 2],
    [0.86, 0.84, 0.09, 3],
    [0.95, 0.4, 0.075, 7],
    [1.2, 1.4, 0.05, 4],
    [1.2, 1.6, 0.05, 0],
    [-0.2, 1.4, 0.05, 5],
    [-0.2, 1.6, 0.05, 8],
  ],
  bandNarrow: [
    [0.16, 0.2, 0.13, 1],
    [0.12, 0.88, 0.13, 5],
    [0.87, 0.21, 0.14, 2],
    [0.48, 0.92, 0.12, 3],
    [0.86, 0.85, 0.15, 7],
    [1.4, 1.4, 0.05, 4],
    [1.4, 1.6, 0.05, 0],
    [0.52, 0.14, 0.09, 5],
    [-0.4, 1.6, 0.05, 8],
  ],
  band: [
    [0.06, 0.42, 0.06, 1],
    [0.2, 0.82, 0.072, 5],
    [0.95, 0.36, 0.07, 2],
    [0.36, 1.02, 0.056, 3],
    [0.83, 0.8, 0.078, 7],
    [0.02, 0.88, 0.06, 4],
    [0.66, 1.02, 0.052, 0],
    [0.82, 0.2, 0.045, 5],
    [0.17, 0.18, 0.05, 8],
  ],
}

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`
const FRAG = `
precision highp float;
#define N ${N}
uniform float uDpr;
uniform vec2 uLight;
uniform float uBevel;
uniform vec4 uPos[N];
uniform vec4 uBox[N];
uniform vec4 uRad[N];
uniform float uMouth[N];
uniform vec3 uA[N];
uniform vec3 uB[N];

float smax(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }

float form(vec2 p, vec4 box, vec4 r, float mouth){
  vec2 rr = p.x > 0.0 ? r.xy : r.zw;
  float c = p.y > 0.0 ? rr.x : rr.y;
  vec2 q = abs(p) - box.xy + c;
  float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - c;
  d = smax(d, box.z - length(p), 0.14);
  d = smax(d, box.w - length(vec2(p.x, max(p.y, 0.0))), 0.16);
  d = smax(d, (p.x - abs(p.y)) * 0.707 - (1.0 - mouth) * 2.4, 0.2);
  return d;
}

float map(vec2 x, out vec3 col){
  float d = 1e5;
  vec3 acc = vec3(0.0);
  float ws = 0.0;
  for (int i = 0; i < N; i++){
    vec4 o = uPos[i];
    float cs = cos(o.w), sn = sin(o.w);
    vec2 p = (x - o.xy) / o.z;
    p = vec2(cs * p.x + sn * p.y, -sn * p.x + cs * p.y);
    float di = form(p, uBox[i], uRad[i], uMouth[i]) * o.z;
    float w = exp(-clamp(di, -200.0, 200.0) * 0.07);
    float g = smoothstep(-1.1, 1.1, p.x * 0.6 - p.y * 0.8);
    acc += mix(uB[i], uA[i], g) * w;
    ws += w;
    float k = 26.0;
    float h = max(k - abs(d - di), 0.0) / k;
    d = min(d, di) - h * h * k * 0.25;
  }
  col = acc / max(ws, 1e-5);
  return d;
}

float lift(float d){
  float x = clamp(-d / uBevel, 0.0, 1.0);
  float m = 1.0 - x;
  return uBevel * sqrt(max(1.0 - m * m, 0.0));
}

void main(){
  vec2 x = gl_FragCoord.xy / uDpr;
  vec3 col, t;
  float d = map(x, col);

  float sd = map(x + vec2(-6.0, 26.0), t);
  float shade = smoothstep(58.0, -70.0, sd) * 0.15;
  vec4 outc = vec4(vec3(0.09, 0.08, 0.28) * shade, shade);

  float a = smoothstep(0.75, -0.75, d);
  if (a > 0.001){
    float e = 1.5;
    float h0 = lift(d);
    float hx = lift(map(x + vec2(e, 0.0), t));
    float hy = lift(map(x + vec2(0.0, e), t));
    vec3 n = normalize(vec3(-(hx - h0) / e, -(hy - h0) / e, 0.9));
    vec3 l = normalize(vec3(uLight, 0.85));
    vec3 v = vec3(0.0, 0.0, 1.0);
    float diff = clamp(dot(n, l) * 0.5 + 0.5, 0.0, 1.0);
    vec3 deep = col * mix(vec3(0.72, 0.66, 0.9), vec3(1.0), 0.25);
    vec3 c = mix(deep, col, smoothstep(0.2, 0.82, diff));
    c += col * 0.1 * smoothstep(0.75, 1.0, diff);
    vec3 hv = normalize(l + v);
    float sp = max(dot(n, hv), 0.0);
    c += vec3(1.0) * (pow(sp, 46.0) * 0.16 + pow(sp, 9.0) * 0.07);
    float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 1.7);
    c = mix(c, min(col * 1.18 + 0.12, 1.0), rim * 0.45 * smoothstep(0.3, -0.7, dot(n.xy, l.xy)));
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    c += grain * 0.022;
    outc = mix(outc, vec4(clamp(c, 0.0, 1.0), 1.0), a);
  }
  gl_FragColor = outc;
}
`

interface Body {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  rotTo: number
  form: number[]
  to: number
  seed: number
}

export function Field({ layout = 'hero', className = '' }: { layout?: 'hero' | 'panel' | 'band'; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' })
    if (!gl) return

    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(prog, 'a')
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    const u = (n: string) => gl.getUniformLocation(prog, n)
    const loc = {
      dpr: u('uDpr'), light: u('uLight'), bevel: u('uBevel'),
      pos: u('uPos'), box: u('uBox'), rad: u('uRad'), mouth: u('uMouth'), A: u('uA'), B: u('uB'),
    }
    gl.uniform3fv(loc.A, new Float32Array(PAIRS.flatMap((p) => p[0])))
    gl.uniform3fv(loc.B, new Float32Array(PAIRS.flatMap((p) => p[1])))

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let W = 0
    let H = 0
    let dpr = 1
    let places: Place[] = LAYOUTS.hero
    const bodies: Body[] = Array.from({ length: N }, (_, i) => ({
      x: 0, y: 0, vx: 0, vy: 0, rot: 0, rotTo: 0, form: [...FORMS[0]], to: 0, seed: i * 1.7,
    }))

    const pick = () => {
      const narrow = layout === 'panel' ? W > H * 1.3 : W < 900
      places = LAYOUTS[narrow ? (`${layout}Narrow` as const) : layout]
    }
    const size = () => {
      const r = canvas.getBoundingClientRect()
      W = Math.max(1, r.width)
      H = Math.max(1, r.height)
      dpr = Math.min(window.devicePixelRatio || 1, W > 1600 ? 1.1 : 1.5)
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      gl.viewport(0, 0, canvas.width, canvas.height)
      pick()
    }
    size()
    places.forEach((p, i) => {
      const b = bodies[i]
      b.x = p[0] * W
      b.y = p[1] * H
      b.to = p[3]
      b.form = [...FORMS[p[3]]]
      b.rot = b.rotTo = [0, 1, 0, -1, 2, 0, 1, 0, 0][i] * (Math.PI / 2)
    })

    let turn = 0
    const change = (i: number) => {
      const b = bodies[i]
      b.to = (b.to + 1 + (i % 3)) % FORMS.length
      b.rotTo += Math.PI / 2
    }
    const nudge = () => {
      change((turn * 4) % N)
      turn++
    }

    const pointer = { x: -9999, y: -9999, lx: -0.5, ly: 0.7 }
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      pointer.x = e.clientX - r.left
      pointer.y = e.clientY - r.top
      pointer.lx = Math.max(-0.9, Math.min(0.9, (pointer.x / W) * 1.8 - 0.9))
      pointer.ly = Math.max(-0.2, Math.min(0.95, 0.95 - (pointer.y / H) * 1.1))
    }

    const pos = new Float32Array(N * 4)
    const box = new Float32Array(N * 4)
    const rad = new Float32Array(N * 4)
    const mouth = new Float32Array(N)
    const light = { x: -0.5, y: 0.7 }

    const draw = (t: number, dt: number) => {
      const k = 1 - Math.exp(-dt * 5.2)
      light.x += (pointer.lx - light.x) * (1 - Math.exp(-dt * 3))
      light.y += (pointer.ly - light.y) * (1 - Math.exp(-dt * 3))
      const base = W
      bodies.forEach((b, i) => {
        const p = places[i]
        const s = p[2] * base
        const hx = p[0] * W + Math.sin(t * 0.42 + b.seed * 2.1) * s * 0.13
        const hy = p[1] * H + Math.cos(t * 0.36 + b.seed * 1.3) * s * 0.15
        let fx = (hx - b.x) * 9
        let fy = (hy - b.y) * 9
        const dx = b.x - pointer.x
        const dy = b.y - pointer.y
        const dist = Math.hypot(dx, dy) || 1
        const reach = s + 130
        if (dist < reach) {
          const f = (1 - dist / reach) * 1500
          fx += (dx / dist) * f
          fy += (dy / dist) * f
        }
        b.vx = (b.vx + fx * dt) * Math.exp(-dt * 4.2)
        b.vy = (b.vy + fy * dt) * Math.exp(-dt * 4.2)
        b.x += b.vx * dt
        b.y += b.vy * dt
        b.rot += (b.rotTo - b.rot) * k
        const f = FORMS[b.to]
        for (let j = 0; j < 9; j++) b.form[j] += (f[j] - b.form[j]) * k
        pos.set([b.x, H - b.y, s, b.rot + Math.sin(t * 0.3 + b.seed) * 0.07], i * 4)
        box.set([b.form[0], b.form[1], b.form[6], b.form[7]], i * 4)
        rad.set([b.form[2], b.form[3], b.form[4], b.form[5]], i * 4)
        mouth[i] = b.form[8]
      })
      gl.uniform1f(loc.dpr, dpr)
      gl.uniform2f(loc.light, light.x, light.y)
      gl.uniform1f(loc.bevel, Math.max(17, Math.min(52, W * 0.031)))
      gl.uniform4fv(loc.pos, pos)
      gl.uniform4fv(loc.box, box)
      gl.uniform4fv(loc.rad, rad)
      gl.uniform1fv(loc.mouth, mouth)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    let raf = 0
    let last = 0
    let nextChange = 1.6
    let clock = 0
    let visible = false
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min((now - last) / 1000, 0.04)
      last = now
      clock += dt
      if (clock > nextChange) {
        nudge()
        nextChange = clock + 1.5
      }
      draw(clock, dt)
    }
    const startLoop = () => {
      if (raf || still) return
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
    const stopLoop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }

    draw(0, 0.016)
    canvas.dataset.ready = '1'

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      if (visible) startLoop()
      else stopLoop()
    })
    io.observe(canvas)
    const ro = new ResizeObserver(() => {
      size()
      if (still || !visible) {
        places.forEach((p, i) => {
          bodies[i].x = p[0] * W
          bodies[i].y = p[1] * H
        })
      }
      draw(clock, 0.016)
    })
    ro.observe(canvas)
    if (!still) {
      window.addEventListener('pointermove', onMove, { passive: true })
      window.addEventListener('blanc:key', nudge)
    }

    return () => {
      stopLoop()
      io.disconnect()
      ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('blanc:key', nudge)
    }
  }, [layout])

  return <canvas ref={ref} className={`s-field-canvas ${className}`} aria-hidden="true" />
}
