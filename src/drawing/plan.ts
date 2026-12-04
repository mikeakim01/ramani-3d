/**
 * A floor plan as drawing geometry, in plan metres (y down, as on screen), ready for the
 * PDF sheet and DXF writers.
 *
 *   - walls: the union of every wall's solid pieces, so corners and junctions have no lines
 *     inside them (drawn filled, "poché", on a sheet; as outlines in CAD)
 *   - doors: leaf and swing; double doors two leaves; sliding doors their panels
 *   - windows: the wall faces carried across and the glass line(s)
 *   - room names with their areas, at the labels
 *   - dimension chains on all four sides: wall junctions and openings, then the overall size
 *
 * Sizes that belong to the paper (text height, dimension offsets) are given in paper
 * millimetres and turned into metres with the drawing scale (100 for 1:100).
 */
import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping'
import { endInset, len, solidPieces } from '../geometry'
import { findRooms, planOfLevel } from '../rooms'
import { styleOf, type Opening, type Pt, type Wall } from '../types'
import type { Level, Underlay } from '../model'
import { stairShape, type Stair } from '../build/levels'
import { textWidth } from './pdf'

export type Layer = 'wall' | 'door' | 'window' | 'stair' | 'room' | 'dim' | 'title'
export type Weight = 'fine' | 'thin' | 'medium' | 'thick'

export interface DLine { a: Pt; b: Pt; layer: Layer; weight: Weight; dash?: boolean }
/** an arc about c, radius r, from angle a0 sweeping by `sweep` (radians, plan axes: x right, y down) */
export interface DArc { c: Pt; r: number; a0: number; sweep: number; layer: Layer; weight: Weight }
export interface DText { p: Pt; text: string; /** paper mm */ size: number; align: 'left' | 'center' | 'right'; layer: Layer; rot?: number; bold?: boolean }

export interface PlanDrawing {
  /** walls: polygons, each an outer ring then holes; rings are closed (first point repeated) */
  walls: Pt[][][]
  lines: DLine[]
  arcs: DArc[]
  texts: DText[]
  /** the building (walls) and everything drawn (with dimensions and text), m */
  building: Box
  extent: Box
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface PlanOptions {
  /** drawing scale denominator: 100 for 1:100 */
  scale: number
  dims?: boolean
  rooms?: boolean
  areas?: boolean
  /** stairs to draw: this floor's (UP) and those arriving from the floor below (DN, dashed) */
  stairs?: { st: Stair; rise: number; down: boolean }[]
}

export const mm = (paperMm: number, scale: number) => (paperMm * scale) / 1000
const add = (p: Pt, u: Pt, s: number, n: Pt, v: number): Pt => ({ x: p.x + u.x * s + n.x * v, y: p.y + u.y * s + n.y * v })

/** clean wall outlines: every solid piece of every wall, ends carried into the wall they meet, merged */
export function wallOutlines(walls: Wall[], opts: { solid?: boolean } = {}): Pt[][][] {
  const polys: Polygon[] = []
  for (const w of walls) {
    const L = len(w)
    if (L < 1e-4 || w.t <= 0) continue
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, n = { x: -u.y, y: u.x }
    const eA = endInset(w, 'a', walls), eB = endInset(w, 'b', walls)
    // solid: ignore doors and windows (the building's outline, for footprints and slabs)
    for (const [s0, s1] of opts.solid ? [[0, L] as [number, number]] : solidPieces(w)) {
      const a = s0 <= 1e-6 ? -eA : s0, b = s1 >= L - 1e-6 ? L + eB : s1
      if (b - a < 1e-4) continue
      const h = w.t / 2
      const ring = [add(w.a, u, a, n, -h), add(w.a, u, b, n, -h), add(w.a, u, b, n, h), add(w.a, u, a, n, h)]
      polys.push([[...ring.map((q) => [q.x, q.y] as [number, number]), [ring[0].x, ring[0].y]]])
    }
  }
  if (!polys.length) return []
  const merged: MultiPolygon = polygonClipping.union(polys[0], ...polys.slice(1))
  return merged.map((poly) => poly.map((ring) => ring.map(([x, y]) => ({ x, y }))))
}

/** door and window symbols in the wall's gap */
function openingSymbol(w: Wall, o: Opening, d: PlanDrawing) {
  const L = len(w)
  const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, n = { x: -u.y, y: u.x }
  const P = (s: number, v: number) => add(w.a, u, s, n, v)
  const s0 = o.at - o.w / 2, s1 = o.at + o.w / 2, f = w.t / 2
  const st = styleOf(o)
  if (o.kind === 'window') {
    // the wall faces carried across (sill lines) and the glass
    d.lines.push({ a: P(s0, -f), b: P(s1, -f), layer: 'window', weight: 'thin' }, { a: P(s0, f), b: P(s1, f), layer: 'window', weight: 'thin' })
    d.lines.push({ a: P(s0, -f), b: P(s0, f), layer: 'window', weight: 'thin' }, { a: P(s1, -f), b: P(s1, f), layer: 'window', weight: 'thin' })
    if (st === 'sliding') {
      d.lines.push({ a: P(s0, -f * 0.25), b: P(o.at + o.w * 0.06, -f * 0.25), layer: 'window', weight: 'thin' }, { a: P(o.at - o.w * 0.06, f * 0.25), b: P(s1, f * 0.25), layer: 'window', weight: 'thin' })
    } else if (st === 'louvre') {
      for (let k = 1; k < 6; k++) { const s = s0 + (o.w * k) / 6; d.lines.push({ a: P(s - f * 0.4, -f * 0.6), b: P(s + f * 0.4, f * 0.6), layer: 'window', weight: 'fine' }) }
    } else {
      d.lines.push({ a: P(s0, -f * 0.15), b: P(s1, -f * 0.15), layer: 'window', weight: 'fine' }, { a: P(s0, f * 0.15), b: P(s1, f * 0.15), layer: 'window', weight: 'fine' })
    }
    return
  }
  const side = o.side ?? 1
  // a leaf from the hinge, square to the wall, and its swing back to the far jamb
  const leaf = (hs: number, r: number, dir: 1 | -1) => {
    const hinge = P(hs, side * f)
    const tip = P(hs, side * (f + r))
    d.lines.push({ a: hinge, b: tip, layer: 'door', weight: 'medium' })
    const aLeaf = Math.atan2(tip.y - hinge.y, tip.x - hinge.x)
    const far = P(hs + dir * r, side * f)
    const aFar = Math.atan2(far.y - hinge.y, far.x - hinge.x)
    let sweep = aFar - aLeaf
    while (sweep > Math.PI) sweep -= 2 * Math.PI
    while (sweep < -Math.PI) sweep += 2 * Math.PI
    d.arcs.push({ c: hinge, r, a0: aLeaf, sweep, layer: 'door', weight: 'fine' })
  }
  if (st === 'single') { if (o.hinge === 'b') leaf(s1, o.w, -1); else leaf(s0, o.w, 1) }
  else if (st === 'double') { leaf(s0, o.w / 2, 1); leaf(s1, o.w / 2, -1) }
  else if (st === 'sliding') {
    // two panels, one each side of the wall's centre, overlapping in the middle
    const k = f * 0.35
    for (const [a, b, v] of [[s0, o.at + o.w * 0.05, -k], [o.at - o.w * 0.05, s1, k]] as const) {
      d.lines.push({ a: P(a, v - f * 0.12), b: P(b, v - f * 0.12), layer: 'door', weight: 'thin' }, { a: P(a, v + f * 0.12), b: P(b, v + f * 0.12), layer: 'door', weight: 'thin' })
      d.lines.push({ a: P(a, v - f * 0.12), b: P(a, v + f * 0.12), layer: 'door', weight: 'thin' }, { a: P(b, v - f * 0.12), b: P(b, v + f * 0.12), layer: 'door', weight: 'thin' })
    }
  } else {
    // an open doorway: the head shown dashed
    d.lines.push({ a: P(s0, 0), b: P(s1, 0), layer: 'door', weight: 'fine', dash: true })
  }
}

/** a dimension line from a to b (on a line parallel to the side), with extension lines back to `from` */
export function dimension(d: PlanDrawing, a: Pt, b: Pt, ext: { a: Pt; b: Pt }, scale: number, vertical: boolean, raise = 0, out: 1 | -1 = -1) {
  const v = Math.hypot(b.x - a.x, b.y - a.y)
  if (v < 0.02) return
  const g = mm(1.5, scale), tick = mm(1.2, scale)
  d.lines.push({ a, b, layer: 'dim', weight: 'fine' })
  for (const [p, q] of [[ext.a, a], [ext.b, b]] as const) {
    const L = Math.hypot(p.x - q.x, p.y - q.y) || 1
    const ux = (q.x - p.x) / L, uy = (q.y - p.y) / L
    d.lines.push({ a: { x: p.x + ux * g, y: p.y + uy * g }, b: { x: q.x + ux * g, y: q.y + uy * g }, layer: 'dim', weight: 'fine' })
    // architectural tick: a short 45° stroke through the point
    d.lines.push({ a: { x: q.x - tick / 2, y: q.y + tick / 2 }, b: { x: q.x + tick / 2, y: q.y - tick / 2 }, layer: 'dim', weight: 'medium' })
  }
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  // the figure in millimetres on the outer side of the line (reading up the sheet on a vertical side);
  // the baseline sits on the line's side, so on the bottom and right the text height is added
  const lift = mm(1 + raise, scale) + (out > 0 ? mm(2.2, scale) : 0)
  d.texts.push(vertical
    ? { p: { x: c.x + out * lift, y: c.y }, text: `${Math.round(v * 1000)}`, size: 2.2, align: 'center', layer: 'dim', rot: -Math.PI / 2 }
    : { p: { x: c.x, y: c.y + out * lift }, text: `${Math.round(v * 1000)}`, size: 2.2, align: 'center', layer: 'dim' })
}

/** a dimension placed by the user: any direction, its line `off` metres to the left of a→b */
function alignedDim(d: PlanDrawing, a: Pt, b: Pt, off: number, scale: number) {
  const L = Math.hypot(b.x - a.x, b.y - a.y)
  if (L < 0.01) return
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y, y: u.x }
  const s = Math.sign(off) || 1
  const A = { x: a.x + n.x * off, y: a.y + n.y * off }, B = { x: b.x + n.x * off, y: b.y + n.y * off }
  const g = mm(1.5, scale), tick = mm(1.2, scale)
  d.lines.push({ a: A, b: B, layer: 'dim', weight: 'fine' })
  for (const [p, q] of [[a, A], [b, B]] as const) {
    if (Math.abs(off) > g) d.lines.push({ a: { x: p.x + n.x * s * g, y: p.y + n.y * s * g }, b: { x: q.x + n.x * s * g, y: q.y + n.y * s * g }, layer: 'dim', weight: 'fine' })
    d.lines.push({ a: { x: q.x - (u.x - n.x) * tick / 2, y: q.y - (u.y - n.y) * tick / 2 }, b: { x: q.x + (u.x - n.x) * tick / 2, y: q.y + (u.y - n.y) * tick / 2 }, layer: 'dim', weight: 'medium' })
  }
  let rot = Math.atan2(u.y, u.x)
  if (rot > Math.PI / 2 + 1e-6) rot -= Math.PI
  else if (rot <= -Math.PI / 2 + 1e-6) rot += Math.PI
  // the figure sits on the line's outer side; "up" for the text is the side away from rot's baseline
  const up = { x: Math.sin(rot), y: -Math.cos(rot) }
  const side = up.x * n.x * s + up.y * n.y * s >= 0 ? 1 : -1
  const lift = mm(1, scale) + (side < 0 ? mm(2.2, scale) : 0)
  const c = { x: (A.x + B.x) / 2 + up.x * side * lift, y: (A.y + B.y) / 2 + up.y * side * lift }
  d.texts.push({ p: c, text: `${Math.round(L * 1000)}`, size: 2.2, align: 'center', layer: 'dim', rot })
}

/** merge positions closer than 5 cm, keep them sorted */
const uniq = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), out: number[] = []
  for (const x of s) if (!out.length || x - out[out.length - 1] > 0.05) out.push(x)
  return out
}

function dimensions(walls: Wall[], box: Box, d: PlanDrawing, scale: number) {
  const tol = 0.6
  const horiz = walls.filter((w) => Math.abs(w.b.y - w.a.y) < 1e-3 && len(w) > 0)
  const vert = walls.filter((w) => Math.abs(w.b.x - w.a.x) < 1e-3 && len(w) > 0)
  const off1 = mm(8, scale), off2 = mm(17, scale)
  const sides = [
    { side: 'top' as const, edge: box.y0, along: horiz, across: vert },
    { side: 'bottom' as const, edge: box.y1, along: horiz, across: vert },
    { side: 'left' as const, edge: box.x0, along: vert, across: horiz },
    { side: 'right' as const, edge: box.x1, along: vert, across: horiz },
  ]
  for (const s of sides) {
    const isH = s.side === 'top' || s.side === 'bottom'
    const sign = s.side === 'top' || s.side === 'left' ? -1 : 1
    const coord = (p: Pt) => (isH ? p.x : p.y), depth = (p: Pt) => (isH ? p.y : p.x)
    // the outside walls on this side, and the walls that meet them
    const outer = s.along.filter((w) => Math.abs(depth(w.a) - s.edge) < w.t / 2 + tol)
    if (!outer.length) continue
    const edgeLine = outer.reduce((m, w) => (sign < 0 ? Math.min(m, depth(w.a) - w.t / 2) : Math.max(m, depth(w.a) + w.t / 2)), sign < 0 ? Infinity : -Infinity)
    const pts: number[] = [isH ? box.x0 : box.y0, isH ? box.x1 : box.y1]
    for (const w of s.across) for (const e of [w.a, w.b]) if (Math.abs(depth(e) - s.edge) < tol + w.t) pts.push(coord(e))
    for (const w of outer) {
      const L = len(w), dir = Math.sign(coord(w.b) - coord(w.a)) || 1
      for (const o of w.openings) for (const k of [o.at - o.w / 2, o.at + o.w / 2]) if (k > 0 && k < L) pts.push(coord(w.a) + dir * k)
    }
    const chain = uniq(pts)
    const at = (c: number, off: number): Pt => (isH ? { x: c, y: edgeLine + sign * off } : { x: edgeLine + sign * off, y: c })
    const base = (c: number): Pt => (isH ? { x: c, y: edgeLine } : { x: edgeLine, y: c })
    // a figure too wide for its gap steps outward, alternating, so neighbours don't collide
    const fig = (v: number): number => mm(textWidth(String(Math.round(v * 1000))) * (2.2 / 0.718) + 1, scale)
    let prevTight = false
    for (let i = 0; i < chain.length - 1; i++) {
      const gap = chain[i + 1] - chain[i]
      const tight: boolean = fig(gap) > gap
      const raise: number = tight && prevTight ? 0 : tight ? 3 : 0
      prevTight = tight && raise > 0
      dimension(d, at(chain[i], off1), at(chain[i + 1], off1), { a: base(chain[i]), b: base(chain[i + 1]) }, scale, !isH, raise, sign as 1 | -1)
    }
    const all = isH ? [box.x0, box.x1] : [box.y0, box.y1]
    if (chain.length > 2) dimension(d, at(all[0], off2), at(all[1], off2), { a: at(all[0], off1), b: at(all[1], off1) }, scale, !isH, 0, sign as 1 | -1)
  }
}

export function planDrawing(lv: Level, underlay: Underlay, opt: PlanOptions): PlanDrawing {
  const scale = opt.scale
  const d: PlanDrawing = { walls: wallOutlines(lv.walls), lines: [], arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 0, y1: 0 }, extent: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  for (const w of lv.walls) for (const o of w.openings) if (len(w) > 0) openingSymbol(w, o, d)

  for (const s of opt.stairs ?? []) stairSymbol(d, s.st, s.rise, s.down, scale)

  // the building's box from the wall outlines
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const poly of d.walls) for (const q of poly[0]) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
  if (!isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1 }
  d.building = { x0, y0, x1, y1 }

  if (opt.rooms !== false) {
    const rooms = findRooms(planOfLevel(lv, underlay))
    for (const l of lv.labels) {
      const room = rooms.find((r) => r.labelId === l.id)
      d.texts.push({ p: l.p, text: l.name.toUpperCase(), size: 2.5, align: 'center', layer: 'room', bold: true })
      if (opt.areas !== false && room && room.area > 0.5) d.texts.push({ p: { x: l.p.x, y: l.p.y + mm(4, scale) }, text: `${room.area.toFixed(1)} m²`, size: 2, align: 'center', layer: 'room' })
    }
  }
  if (opt.dims !== false) {
    dimensions(lv.walls, d.building, d, scale)
    for (const dl of lv.dims ?? []) alignedDim(d, dl.a, dl.b, dl.off, scale)
  }

  // everything drawn
  let e = { ...d.building }
  const grow = (p: Pt, r = 0) => { e = { x0: Math.min(e.x0, p.x - r), y0: Math.min(e.y0, p.y - r), x1: Math.max(e.x1, p.x + r), y1: Math.max(e.y1, p.y + r) } }
  for (const l of d.lines) { grow(l.a); grow(l.b) }
  for (const a of d.arcs) grow(a.c, a.r)
  for (const t of d.texts) grow(t.p, mm(t.size * 1.2, scale))
  d.extent = e
  return d
}

/** points along an arc (for writers without arcs, and for tests) */
export function arcPoints(a: DArc, n = 12): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = a.a0 + (a.sweep * i) / n
    return { x: a.c.x + a.r * Math.cos(t), y: a.c.y + a.r * Math.sin(t) }
  })
}

/**
 * A stair on plan: its outline, a line at each riser, and the walking line from the
 * foot with an arrowhead at the top, labelled UP (or DN, dashed, on the floor above).
 */
export function stairSymbol(d: PlanDrawing, st: Stair, rise: number, down: boolean, scale: number) {
  const sh = stairShape(st, rise)
  const ln = (a: Pt, b: Pt, weight: Weight = 'thin', dash = down) => d.lines.push({ a, b, layer: 'stair', weight, dash })
  const o = sh.outline
  for (let i = 0; i < o.length; i++) ln(o[i], o[(i + 1) % o.length], 'medium')
  for (const q of sh.steps) ln(q.corners[1], q.corners[2])
  const path = sh.path
  for (let i = 1; i < path.length; i++) ln(path[i - 1], path[i], 'fine', false)
  const end = path[path.length - 1], prev = path[path.length - 2]
  const ang = Math.atan2(end.y - prev.y, end.x - prev.x), ah = mm(2.5, scale)
  for (const s of [-0.45, 0.45]) ln({ x: end.x - ah * Math.cos(ang + s), y: end.y - ah * Math.sin(ang + s) }, end, 'fine', false)
  const f = path[0]
  d.texts.push({ p: { x: f.x, y: f.y - mm(1.5, scale) }, text: down ? 'DN' : 'UP', size: 2, align: 'center', layer: 'stair', bold: true })
  if (!down) d.texts.push({ p: { x: f.x, y: f.y + mm(3.5, scale) }, text: `${sh.risers} R @ ${Math.round(sh.riser * 1000)}`, size: 1.6, align: 'center', layer: 'stair' })
}
