/**
 * Floors and stairs.
 *
 * Levels stack by their `elevation` (finished floor level above the ground floor's, m).
 * Between a level and the one above sits the upper level's slab (`slab`, m). A stair belongs
 * to the level it starts on and climbs to the next level up; the slab above gets a hole over it.
 *
 * Stairs are built to the usual domestic rules of thumb: risers of at most 175 mm, goings of
 * 275 mm (2R + G between 550 and 700 mm), flights at least 900 mm wide.
 */
import polygonClipping from 'polygon-clipping'
import { emptyLevel, type Level, type Project, type Railing, type Underlay } from '../model'
import { len, uid, type Pt, type Wall } from '../types'
import { wallOutlines } from '../drawing/plan'

export interface Stair {
  id: string
  /** the foot of the stair: middle of the front edge of the first step, plan m */
  x: number
  y: number
  /** direction of travel going up, radians in plan axes (0: +x, π/2: down the sheet) */
  dir: number
  /** flight width, m */
  width: number
  kind: 'straight' | 'u'
  /** U stairs: which side the second flight comes back on (+1: to the left going up) */
  turn?: 1 | -1
  /** balustrade on the open sides (none: no railing, the older look) */
  rail?: Railing
  /** open treads: timber treads with nothing under them, instead of solid concrete steps */
  open?: boolean
}

export const MAX_RISER = 0.175
export const GOING = 0.275
export const SLAB = 0.15

/** floor-to-floor height above level i: up to the next level, or its walls plus a slab */
export function storeyRise(p: Project, i: number): number {
  const lv = p.levels[i]
  const above = levelsByHeight(p).find((j) => p.levels[j].elevation > lv.elevation + 0.01)
  return above !== undefined ? p.levels[above].elevation - lv.elevation : lv.wallHeight + SLAB
}

/** level indices from the lowest floor up */
export const levelsByHeight = (p: Project) => p.levels.map((_, i) => i).sort((a, b) => p.levels[a].elevation - p.levels[b].elevation)

/** the level below / above level i, if any */
export const levelBelow = (p: Project, i: number) => { const o = levelsByHeight(p); const k = o.indexOf(i); return k > 0 ? o[k - 1] : undefined }
export const levelAbove = (p: Project, i: number) => { const o = levelsByHeight(p); const k = o.indexOf(i); return k >= 0 && k < o.length - 1 ? o[k + 1] : undefined }

export interface StepBox { corners: Pt[]; top: number }
export interface StairShape {
  risers: number
  riser: number
  going: number
  /** treads and landings, each a 4-corner footprint and its top height above the floor */
  steps: StepBox[]
  /** the outline on plan (for the hole in the slab above and for drawings) */
  outline: Pt[]
  /** the walking line up the stair, for the arrow on plans */
  path: Pt[]
  length: number
}

/** The steps of a stair climbing `rise` metres. */
export function stairShape(st: Stair, rise: number): StairShape {
  const n = Math.max(2, Math.ceil(rise / MAX_RISER - 1e-6))
  const r = rise / n, g = GOING, w = st.width
  const u = { x: Math.cos(st.dir), y: Math.sin(st.dir) }
  const v = { x: -u.y, y: u.x } // to the left going up (plan axes, y down)
  const P = (a: number, b: number): Pt => ({ x: st.x + u.x * a + v.x * b, y: st.y + u.y * a + v.y * b })
  const rect = (a0: number, a1: number, b0: number, b1: number) => [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)]
  const steps: StepBox[] = []
  if (st.kind === 'u') {
    const turn = st.turn ?? 1, gap = 0.1
    const k = Math.ceil(n / 2), m = n - k
    // first flight: k risers, k-1 treads, then the landing across both flights
    for (let i = 0; i < k - 1; i++) steps.push({ corners: rect(i * g, (i + 1) * g, -w / 2, w / 2), top: (i + 1) * r })
    const a1 = (k - 1) * g
    const b0 = turn > 0 ? -w / 2 : -w / 2 - w - gap, b1 = turn > 0 ? w / 2 + w + gap : w / 2
    steps.push({ corners: rect(a1, a1 + w, b0, b1), top: k * r })
    // second flight comes back on the other side: m risers, m-1 treads
    const off = turn * (w + gap)
    for (let i = 0; i < m - 1; i++) steps.push({ corners: rect(a1 - (i + 1) * g, a1 - i * g, off - w / 2, off + w / 2), top: (k + i + 1) * r })
    const outline = rect(0, a1 + w, b0, b1)
    const path = [P(0, 0), P(a1 + w / 2, 0), P(a1 + w / 2, off), P(a1 - (m - 1) * g, off)]
    return { risers: n, riser: r, going: g, steps, outline, path, length: a1 + w }
  }
  for (let i = 0; i < n - 1; i++) steps.push({ corners: rect(i * g, (i + 1) * g, -w / 2, w / 2), top: (i + 1) * r })
  const L = (n - 1) * g
  return { risers: n, riser: r, going: g, steps, outline: rect(0, L, -w / 2, w / 2), path: [P(0, 0), P(L, 0)], length: L }
}

export function newStair(at: Pt, dir: number): Stair {
  return { id: uid('st'), x: at.x, y: at.y, dir, width: 1.0, kind: 'straight' }
}

/** Walls on the outside of the building: a point just past one of its faces lies outside the outline. */
export function externalWalls(walls: Wall[]): Wall[] {
  const outer = wallOutlines(walls, { solid: true }).map((poly) => poly[0])
  // the building's filled footprint: each outline's outer ring with its holes (the rooms) filled in
  const inside = (q: Pt) => outer.some((ring) => pointInRing(q, ring))
  return walls.filter((w) => {
    const L = len(w)
    if (L < 1e-3) return false
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, n = { x: -u.y, y: u.x }
    for (const s of [0.25, 0.5, 0.75]) {
      const m = { x: w.a.x + u.x * L * s, y: w.a.y + u.y * L * s }
      for (const side of [-1, 1]) if (!inside({ x: m.x + n.x * side * (w.t / 2 + 0.15), y: m.y + n.y * side * (w.t / 2 + 0.15) })) return true
    }
    return false
  })
}

export function pointInRing(q: Pt, ring: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** the building's footprint on a level: wall outlines with the rooms inside filled */
export function footprintRings(walls: Wall[]): Pt[][] {
  const outs = wallOutlines(walls, { solid: true }).map((poly) => poly[0].map((q) => [q.x, q.y] as [number, number]))
  if (!outs.length) return []
  const polys = outs.map((r) => [r] as [[number, number][]])
  const u = polygonClipping.union(polys[0], ...polys.slice(1))
  return u.map((poly) => poly[0].map(([x, y]) => ({ x, y })))
}

const ordinal = ['Ground', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']
export const floorName = (k: number) => `${ordinal[k] ?? `Level ${k}`} floor`

export type NewFloorFrom = 'outside' | 'all' | 'empty'

/**
 * Add a floor above the top one: at its walls' height plus a slab, starting from the
 * outside walls of the floor below (windows kept, doors to the outside become windows),
 * all of its walls, or nothing.
 */
export function addFloor(p: Project, from: NewFloorFrom): number {
  const order = levelsByHeight(p)
  const top = p.levels[order[order.length - 1]]
  const lv: Level = { ...emptyLevel(floorName(order.length)), wallHeight: top.wallHeight, slab: SLAB }
  lv.elevation = Math.round((top.elevation + top.wallHeight + SLAB) * 1000) / 1000
  const src = from === 'outside' ? externalWalls(top.walls) : from === 'all' ? top.walls : []
  lv.walls = src.map((w) => ({
    ...w,
    id: uid('w'),
    a: { ...w.a },
    b: { ...w.b },
    openings: w.openings.map((o) => (from === 'outside' && o.kind === 'door' ? { id: uid('o'), kind: 'window' as const, at: o.at, w: Math.min(o.w, 1.5) } : { ...o, id: uid('o') })),
  }))
  p.levels.push(lv)
  return p.levels.length - 1
}

/** Move everything on a level (walls, names, dimensions, stairs, its own drawing) by dx, dy metres. */
export function shiftLevel(lv: Level, dx: number, dy: number) {
  for (const w of lv.walls) { w.a = { x: w.a.x + dx, y: w.a.y + dy }; w.b = { x: w.b.x + dx, y: w.b.y + dy } }
  for (const l of lv.labels) l.p = { x: l.p.x + dx, y: l.p.y + dy }
  for (const d of lv.dims ?? []) { d.a = { x: d.a.x + dx, y: d.a.y + dy }; d.b = { x: d.b.x + dx, y: d.b.y + dy } }
  for (const s of lv.stairs ?? []) { s.x += dx; s.y += dy }
  if (lv.underlay) lv.underlay = { ...lv.underlay, ox: (lv.underlay.ox ?? 0) + dx, oy: (lv.underlay.oy ?? 0) + dy }
}

/**
 * Line a floor read from its own drawing up with the floor below: the outsides of the two
 * buildings are matched by their nearest corners (top-left first), then the floor is moved.
 */
export function alignToBelow(lv: Level, below: Level): { dx: number; dy: number } {
  const box = (ws: Wall[]) => {
    const rings = footprintRings(ws)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const r of rings) for (const q of r) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
    return isFinite(x0) ? { x0, y0, x1, y1 } : null
  }
  const a = box(lv.walls), b = box(below.walls)
  if (!a || !b) return { dx: 0, dy: 0 }
  // pick the pair of corners that agree best: an upper floor usually shares at least one outside corner
  const cands = [[a.x0, a.y0, b.x0, b.y0], [a.x1, a.y0, b.x1, b.y0], [a.x0, a.y1, b.x0, b.y1], [a.x1, a.y1, b.x1, b.y1]]
  let best = { dx: b.x0 - a.x0, dy: b.y0 - a.y0 }, bestErr = Infinity
  for (const [ax, ay, bx, by] of cands) {
    const dx = bx - ax, dy = by - ay
    const err = Math.abs(a.x0 + dx - b.x0) + Math.abs(a.x1 + dx - b.x1) + Math.abs(a.y0 + dy - b.y0) + Math.abs(a.y1 + dy - b.y1)
    if (err < bestErr - 1e-9) { bestErr = err; best = { dx, dy } }
  }
  shiftLevel(lv, best.dx, best.dy)
  return best
}

/** the drawing shown under a level: its own, else the project's */
export const underlayOf = (p: Project, lv: Level): Underlay => lv.underlay ?? p.underlay

/** the stairs drawn on a floor's plan: its own going up, and those arriving from the floor below */
export function stairsOnPlan(p: Project, li: number): { st: Stair; rise: number; down: boolean }[] {
  const out = (p.levels[li].stairs ?? []).map((st) => ({ st, rise: storeyRise(p, li), down: false }))
  const bi = levelBelow(p, li)
  if (bi !== undefined) for (const st of p.levels[bi].stairs ?? []) out.push({ st, rise: storeyRise(p, bi), down: true })
  return out
}
