import type { Opening, Wall } from './types'
import { uid } from './types'

/**
 * Wall finder for orthogonal floor plans, in the browser.
 *
 * 1. Threshold the sheet (Otsu) into ink / paper.
 * 2. Walls drawn as two thin parallel lines are closed into solid bands.
 * 3. A distance transform finds the typical wall half-thickness; an opening
 *    of that size removes text, dimension lines, door swings and hatching.
 * 4. Long horizontal and vertical runs of the remaining ink are grouped into
 *    wall rectangles, turned into centre lines and trimmed at junctions.
 * 5. Collinear walls separated by a short gap are joined; the gap becomes a
 *    window if thin lines cross it (the usual window symbol), else a door.
 */
export interface DetectOptions {
  /** 0.5 … 1.5: lower keeps thinner walls, higher removes more clutter */
  sensitivity: number
  style: 'auto' | 'solid' | 'double'
}
export interface DetectResult {
  walls: Wall[]
  style: 'solid' | 'double'
  halfT: number
  ms: number
}

const MAX_WORK = 1600

export interface WallMask {
  /** 1 where the drawing has wall-thick ink (text, dimensions and door swings removed) */
  walls: Uint8Array
  /** all ink */
  ink: Uint8Array
  W: number
  H: number
  /** work-image pixels per source pixel */
  k: number
  style: 'solid' | 'double'
  /** wall half-thickness in work pixels */
  ht: number
}

/** Steps 1–3: the wall-only mask of a drawing at a working resolution of at most `maxWork` px. */
export function wallMask(src: HTMLCanvasElement | HTMLImageElement, opt: DetectOptions, maxWork = MAX_WORK): WallMask {
  const sw = 'naturalWidth' in src ? src.naturalWidth : src.width
  const sh = 'naturalHeight' in src ? src.naturalHeight : src.height
  const k = Math.min(1, maxWork / Math.max(sw, sh))
  const W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k))
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, W, H)
  g.drawImage(src, 0, 0, W, H)
  const px = g.getImageData(0, 0, W, H).data

  // 1. grey + Otsu
  const gray = new Uint8Array(W * H)
  const hist = new Uint32Array(256)
  for (let i = 0; i < W * H; i++) {
    const v = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) | 0
    gray[i] = v
    hist[v]++
  }
  const thr = Math.min(200, Math.max(60, otsu(hist, W * H)))
  let ink = new Uint8Array(W * H)
  let inkCount = 0
  for (let i = 0; i < W * H; i++) if (gray[i] < thr) { ink[i] = 1; inkCount++ }

  // 2. solid or double-line walls?
  let dist = distTo(ink, W, H, 0) // distance to nearest paper pixel
  let halfT = ridgeMode(dist, W, H, 2)
  let style: 'solid' | 'double' = opt.style === 'auto' ? (halfT.share < 0.04 ? 'double' : 'solid') : opt.style
  if (style === 'double') {
    const spacing = lineSpacing(ink, W, H)
    const rc = Math.max(2, Math.ceil(spacing / 2) + 1)
    const grown = threshold(distTo(ink, W, H, 1), (d) => d <= rc) // dilate
    ink = threshold(distTo(grown, W, H, 0), (d) => d > rc) // erode back
    dist = distTo(ink, W, H, 0)
    halfT = ridgeMode(dist, W, H, 2)
  }
  const ht = Math.max(1.5, halfT.v)

  // 3. opening of radius r keeps only wall-thick ink
  const r = Math.max(1.2, ht * 0.55 * opt.sensitivity)
  const core = threshold(dist, (d) => d >= r)
  const walls = threshold(distTo(core, W, H, 1), (d) => d <= r + 0.5)
  return { walls, ink, W, H, k, style, ht }
}

export function detectWalls(src: HTMLCanvasElement | HTMLImageElement, opt: DetectOptions): DetectResult {
  const t0 = performance.now()
  const { walls, ink, W, H, k, style, ht } = wallMask(src, opt)

  // 4. rectangles → centre lines
  const minLen = Math.max(14, ht * 4)
  const maxThick = ht * 2 * 2.4
  const minThick = Math.max(2, ht * 0.9)
  const hRects = runs(walls, W, H, false, minLen, ht).filter((q) => q.thick >= minThick && q.thick <= maxThick)
  const vRects = runs(walls, W, H, true, minLen, ht).filter((q) => q.thick >= minThick && q.thick <= maxThick)
  let segs: Seg[] = [
    ...hRects.map((q) => ({ h: true, c: q.c, s0: q.s0, s1: q.s1, t: q.thick, open: [] as Gap[] })),
    ...vRects.map((q) => ({ h: false, c: q.c, s0: q.s0, s1: q.s1, t: q.thick, open: [] as Gap[] })),
  ]
  trimAtJunctions(segs)
  const maxGap = Math.max(110, ht * 22)
  segs = joinCollinear(segs, maxGap, ink, W, H)
  extendToWalls(segs, maxGap, ink, W, H)
  segs = segs.filter((s) => s.s1 - s.s0 >= Math.max(12, ht * 3))

  // back to image pixels
  const f = 1 / k
  const out: Wall[] = segs.map((s) => ({
    id: uid('w'),
    a: s.h ? { x: s.s0 * f, y: s.c * f } : { x: s.c * f, y: s.s0 * f },
    b: s.h ? { x: s.s1 * f, y: s.c * f } : { x: s.c * f, y: s.s1 * f },
    t: s.t * f,
    openings: s.open.map((o): Opening => ({ id: uid('o'), kind: o.kind, at: (o.m - s.s0) * f, w: o.w * f })),
  }))
  return { walls: out, style, halfT: ht / k, ms: Math.round(performance.now() - t0) }
}

// ---------------------------------------------------------------------------

interface Gap { m: number; w: number; kind: 'door' | 'window' }
interface Seg { h: boolean; c: number; s0: number; s1: number; t: number; open: Gap[] }

function otsu(hist: Uint32Array, n: number) {
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0, wB = 0, best = 0, thr = 128
  for (let i = 0; i < 256; i++) {
    wB += hist[i]
    if (!wB) continue
    const wF = n - wB
    if (!wF) break
    sumB += i * hist[i]
    const mB = sumB / wB, mF = (sum - sumB) / wF
    const v = wB * wF * (mB - mF) * (mB - mF)
    if (v > best) { best = v; thr = i }
  }
  return thr
}

/** Chamfer (3-4) distance to the nearest pixel whose mask value equals `src`. */
export function distTo(mask: Uint8Array, W: number, H: number, src: 0 | 1): Float32Array {
  const INF = 1e9
  const d = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) d[i] = mask[i] === src ? 0 : INF
  const a = 1, b = Math.SQRT2
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      let v = d[i]
      if (v === 0) continue
      if (x > 0) v = Math.min(v, d[i - 1] + a)
      if (y > 0) {
        v = Math.min(v, d[i - W] + a)
        if (x > 0) v = Math.min(v, d[i - W - 1] + b)
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + b)
      }
      d[i] = v
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x
      let v = d[i]
      if (v === 0) continue
      if (x < W - 1) v = Math.min(v, d[i + 1] + a)
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + a)
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + b)
        if (x > 0) v = Math.min(v, d[i + W - 1] + b)
      }
      d[i] = v
    }
  return d
}

function threshold(d: Float32Array, f: (v: number) => boolean) {
  const m = new Uint8Array(d.length)
  for (let i = 0; i < d.length; i++) if (f(d[i])) m[i] = 1
  return m
}

/** Most common ridge value of the distance map at or above `min` (≈ wall half-thickness). */
function ridgeMode(d: Float32Array, W: number, H: number, min: number) {
  const bins = new Float64Array(80)
  let ridges = 0, thick = 0
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      const v = d[i]
      if (v < 1) continue
      if (v >= d[i - 1] && v >= d[i + 1] && v >= d[i - W] && v >= d[i + W]) {
        ridges++
        if (v >= min) {
          thick++
          const bin = Math.min(79, Math.round(v * 2))
          bins[bin] += v // weight thicker ridges a little
        }
      }
    }
  let bi = 0
  for (let i = 0; i < 80; i++) if (bins[i] > bins[bi]) bi = i
  return { v: bi / 2 || 0, share: ridges ? thick / ridges : 0 }
}

/** Typical gap between thin parallel lines (double-line walls), in px. */
function lineSpacing(ink: Uint8Array, W: number, H: number) {
  const hist = new Uint32Array(48)
  const scan = (vert: boolean) => {
    const N = vert ? W : H, M = vert ? H : W
    for (let a = 0; a < N; a += 2) {
      let lastEnd = -1, runStart = -1
      for (let b = 0; b <= M; b++) {
        const on = b < M && ink[vert ? b * W + a : a * W + b] === 1
        if (on && runStart < 0) runStart = b
        if (!on && runStart >= 0) {
          const runLen = b - runStart
          if (runLen <= 3) {
            if (lastEnd >= 0) {
              const gap = runStart - lastEnd
              if (gap >= 3 && gap < 48) hist[gap]++
            }
            lastEnd = b
          } else lastEnd = -1
          runStart = -1
        }
      }
    }
  }
  scan(false)
  scan(true)
  let bi = 6
  for (let i = 4; i < 48; i++) if (hist[i] > hist[bi]) bi = i
  return bi
}

interface Rect { c: number; s0: number; s1: number; thick: number }

/** Group long runs of wall ink on consecutive rows (or columns) into rectangles. */
function runs(m: Uint8Array, W: number, H: number, vert: boolean, minLen: number, ht: number): Rect[] {
  const N = vert ? W : H, M = vert ? H : W
  const tol = ht * 2 + 3
  type G = { s0: number; s1: number; a0: number; a1: number; s0sum: number; s1sum: number; rows: number }
  let active: G[] = []
  const done: G[] = []
  for (let a = 0; a < N; a++) {
    const rs: [number, number][] = []
    let st = -1
    for (let b = 0; b <= M; b++) {
      const on = b < M && m[vert ? b * W + a : a * W + b] === 1
      if (on && st < 0) st = b
      if (!on && st >= 0) { if (b - st >= minLen) rs.push([st, b]); st = -1 }
    }
    const next: G[] = []
    const used = new Set<G>()
    for (const [s0, s1] of rs) {
      let best: G | null = null
      for (const gp of active) {
        if (used.has(gp)) continue
        if (Math.abs(gp.s0 - s0) <= tol && Math.abs(gp.s1 - s1) <= tol) { best = gp; break }
      }
      if (best) {
        used.add(best)
        best.a1 = a
        best.s0sum += s0
        best.s1sum += s1
        best.rows++
        best.s0 = Math.min(best.s0, s0)
        best.s1 = Math.max(best.s1, s1)
        next.push(best)
      } else next.push({ s0, s1, a0: a, a1: a, s0sum: s0, s1sum: s1, rows: 1 })
    }
    for (const gp of active) if (!used.has(gp)) done.push(gp)
    active = next
  }
  done.push(...active)
  return done.map((gp) => ({ c: (gp.a0 + gp.a1 + 1) / 2, s0: gp.s0, s1: gp.s1, thick: gp.a1 - gp.a0 + 1 }))
}

/** Pull wall ends that stop inside a perpendicular wall back to its centre line. */
function trimAtJunctions(segs: Seg[]) {
  for (const s of segs)
    for (const p of segs) {
      if (p.h === s.h) continue
      const within = p.s0 - p.t <= s.c && s.c <= p.s1 + p.t
      if (!within) continue
      if (Math.abs(s.s0 - (p.c - p.t / 2)) <= p.t * 0.75 || (s.s0 >= p.c - p.t && s.s0 <= p.c + p.t / 2)) s.s0 = p.c
      if (Math.abs(s.s1 - (p.c + p.t / 2)) <= p.t * 0.75 || (s.s1 <= p.c + p.t && s.s1 >= p.c - p.t / 2)) s.s1 = p.c
    }
}

/** Ink coverage across a gap: thin lines crossing most of it read as a window. */
function gapKind(h: boolean, c: number, g0: number, g1: number, t: number, ink: Uint8Array, W: number, H: number): 'door' | 'window' {
  let hit = 0, n = 0
  const half = Math.max(1, t / 2 - 0.5)
  for (let s = Math.ceil(g0 + 1); s < g1 - 1; s++) {
    n++
    for (let o = -half; o <= half; o += 0.5) {
      const x = Math.round(h ? s : c + o), y = Math.round(h ? c + o : s)
      if (x < 0 || y < 0 || x >= W || y >= H) continue
      if (ink[y * W + x]) { hit++; break }
    }
  }
  return n && hit / n > 0.6 ? 'window' : 'door'
}

/** Join collinear walls across short gaps; each gap becomes an opening. */
function joinCollinear(segs: Seg[], maxGap: number, ink: Uint8Array, W: number, H: number): Seg[] {
  const out: Seg[] = []
  for (const dirH of [true, false]) {
    const list = segs.filter((s) => s.h === dirH).sort((p, q) => p.c - q.c || p.s0 - q.s0)
    const used = new Set<Seg>()
    for (const s of list) {
      if (used.has(s)) continue
      used.add(s)
      const cur: Seg = { ...s, open: [...s.open] }
      let grown = true
      while (grown) {
        grown = false
        for (const q of list) {
          if (used.has(q)) continue
          const tMax = Math.max(cur.t, q.t)
          if (Math.abs(q.c - cur.c) > tMax * 0.6 || Math.abs(q.t - cur.t) > tMax * 0.6) continue
          const gap = q.s0 - cur.s1
          if (q.s0 < cur.s0) continue
          if (gap < -tMax) {
            // overlapping duplicate
            cur.s1 = Math.max(cur.s1, q.s1)
            used.add(q)
            grown = true
            continue
          }
          if (gap > 0 && gap <= maxGap) {
            cur.open.push({ m: (cur.s1 + q.s0) / 2, w: gap, kind: gapKind(dirH, cur.c, cur.s1, q.s0, cur.t, ink, W, H) })
            cur.open.push(...q.open)
            cur.s1 = q.s1
            used.add(q)
            grown = true
          } else if (gap <= 0) {
            cur.s1 = Math.max(cur.s1, q.s1)
            used.add(q)
            grown = true
          }
        }
      }
      out.push(cur)
    }
  }
  return out
}

/** A wall that stops short of a perpendicular wall (door beside a corner) is extended to it. */
function extendToWalls(segs: Seg[], maxGap: number, ink: Uint8Array, W: number, H: number) {
  for (const s of segs)
    for (const end of [0, 1] as const) {
      const e = end === 0 ? s.s0 : s.s1
      let best: { p: Seg; d: number } | null = null
      for (const p of segs) {
        if (p.h === s.h) continue
        if (s.c < p.s0 - p.t || s.c > p.s1 + p.t) continue
        const d = end === 0 ? e - p.c : p.c - e
        if (d < -p.t * 0.6 || d > maxGap) continue
        if (!best || d < best.d) best = { p, d }
      }
      if (!best) continue
      const face = best.p.t / 2
      if (best.d > face + s.t) {
        const g0 = end === 0 ? best.p.c + face : e
        const g1 = end === 0 ? e : best.p.c - face
        s.open.push({ m: (g0 + g1) / 2, w: g1 - g0, kind: gapKind(s.h, s.c, g0, g1, s.t, ink, W, H) })
      }
      if (end === 0) s.s0 = best.p.c
      else s.s1 = best.p.c
    }
}
