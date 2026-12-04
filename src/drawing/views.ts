/**
 * Elevations, sections and the roof plan, made from the model (every floor, its walls,
 * openings, slabs and stairs, and the roof) as drawing geometry for the sheets and the DXF.
 *
 * Hidden lines are removed by painting from the front: each face is projected onto the
 * paper, the part not covered by nearer faces is drawn (its outline), and it then covers
 * what lies behind it. Windows and doors are drawn when they can be seen.
 *
 * Coordinates: drawings use paper-like axes in metres, x to the right and y down, so a
 * height h is drawn at y = −h. Plan coordinates are x right, y down the sheet.
 */
import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from 'polygon-clipping'
import type { Project, Level } from '../model'
import { DEFAULTS, styleOf, type Pt, type Wall } from '../types'
import { len } from '../geometry'
import { findRooms, planOfLevel } from '../rooms'
import { footprint, roofGeometry, roofOverhang, roofPitch, type RoofFace } from '../roof'
import { footprintRings, levelBelow, levelsByHeight, stairShape, storeyRise, underlayOf } from '../build/levels'
import { dimension, mm, wallOutlines, type Box, type DLine, type Layer, type PlanDrawing, type Weight } from './plan'

type V3 = { x: number; y: number; h: number }
type Pair = [number, number]

/** a side of the building, by the way its face looks on the plan */
export type Side = 'down' | 'up' | 'left' | 'right'
const NORMAL: Record<Side, Pt> = { down: { x: 0, y: 1 }, up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }

export interface ViewDrawing extends PlanDrawing {
  kind: 'elevation' | 'section' | 'roof'
  title: string
  /** a line under the title: what the view shows */
  note?: string
}

/** the compass name of a direction on the plan, with north `north` degrees clockwise from the top of the sheet */
export function compass(v: Pt, north: number): string {
  const b = ((((Math.atan2(v.x, -v.y) * 180) / Math.PI - north) % 360) + 360) % 360
  return ['NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST'][Math.round(b / 45) % 8]
}

// ------------------------------------------------------------------ the model, as faces

interface Face { pts: V3[]; layer: Layer; weight: Weight }
interface Detail { at: V3; lines: [V3, V3][]; weight: Weight; layer: Layer }

const shownLevels = (p: Project) => levelsByHeight(p).filter((i) => p.levels[i].walls.length)

/** drop points where the outline runs straight on, so a wall face is one face */
function simplify(ring: Pt[]): Pt[] {
  const r = ring.length > 1 && ring[0].x === ring[ring.length - 1].x && ring[0].y === ring[ring.length - 1].y ? ring.slice(0, -1) : ring.slice()
  let changed = true
  while (changed && r.length > 3) {
    changed = false
    for (let i = 0; i < r.length; i++) {
      const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length]
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
      if (Math.abs(cross) < 1e-6 || Math.hypot(b.x - a.x, b.y - a.y) < 1e-4) { r.splice(i, 1); changed = true; break }
    }
  }
  return r
}

const inRing = (q: Pt, ring: Pt[]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
const inPoly = (q: Pt, poly: Pt[][]) => inRing(q, poly[0]) && !poly.slice(1).some((h) => inRing(q, h))

/** vertical faces of the walls of one floor: every edge of the solid outline, with the side it faces */
function wallFaces(lv: Level): { a: Pt; b: Pt; n: Pt; h0: number; h1: number }[] {
  const out: { a: Pt; b: Pt; n: Pt; h0: number; h1: number }[] = []
  for (const poly of wallOutlines(lv.walls, { solid: true })) {
    for (const ring0 of poly) {
      const ring = simplify(ring0)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length]
        const L = Math.hypot(b.x - a.x, b.y - a.y)
        if (L < 0.01) continue
        let n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        // the face looks away from the solid
        if (inPoly({ x: m.x + n.x * 0.004, y: m.y + n.y * 0.004 }, poly)) n = { x: -n.x, y: -n.y }
        out.push({ a, b, n, h0: lv.elevation, h1: lv.elevation + lv.wallHeight })
      }
    }
  }
  return out
}

/** the drawn lines of a window or door seen face on, at its wall face (a: left end, u: along, h0: floor) */
function openingDetail(w: Wall, k: number, side: number, lv: Level): Detail[] {
  const o = w.openings[k]
  const L = len(w)
  if (L < 0.01) return []
  const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, n = { x: -u.y * side, y: u.x * side }
  const H = lv.wallHeight, z = lv.elevation
  const head = Math.min(H - 0.05, o.head ?? DEFAULTS.head)
  const sill = o.kind === 'door' ? 0 : Math.max(0, Math.min(head - 0.3, o.sill ?? DEFAULTS.sill))
  const P = (s: number, h: number): V3 => ({ x: w.a.x + u.x * s + n.x * (w.t / 2 + 0.005), y: w.a.y + u.y * s + n.y * (w.t / 2 + 0.005), h: z + h })
  const s0 = o.at - o.w / 2, s1 = o.at + o.w / 2
  const lines: [V3, V3][] = []
  const rect = (a0: number, a1: number, b0: number, b1: number) => { lines.push([P(a0, b0), P(a1, b0)], [P(a1, b0), P(a1, b1)], [P(a1, b1), P(a0, b1)], [P(a0, b1), P(a0, b0)]) }
  rect(s0, s1, sill, head)
  const f = 0.05
  const style = styleOf(o)
  if (o.kind === 'window') {
    rect(s0 + f, s1 - f, sill + f, head - f)
    // sill projecting below
    lines.push([P(s0 - 0.04, sill - 0.03), P(s1 + 0.04, sill - 0.03)], [P(s0 - 0.04, sill - 0.03), P(s0 - 0.04, sill)], [P(s1 + 0.04, sill - 0.03), P(s1 + 0.04, sill)])
    const panes = Math.max(1, Math.round(o.w / 0.6))
    if (style === 'louvre') for (let h = sill + f + 0.1; h < head - f; h += 0.1) lines.push([P(s0 + f, h), P(s1 - f, h)])
    else for (let i = 1; i < panes; i++) { const s = s0 + (o.w * i) / panes; lines.push([P(s, sill + f), P(s, head - f)]) }
  } else {
    if (style === 'double' || style === 'sliding') lines.push([P(o.at, 0), P(o.at, head - f)])
    rect(s0 + f, s1 - f, 0, head - f)
    // a handle
    const hs = style === 'double' ? o.at - 0.08 : s1 - f - 0.1
    lines.push([P(hs, 1.0), P(hs, 1.1)])
  }
  return [{ at: P(o.at, (sill + head) / 2), lines, weight: 'fine', layer: 'window' }]
}

/** the roof of the building (on the top floor), as faces and boxes, in plan coordinates */
function roofOf(p: Project) {
  const order = shownLevels(p)
  if (!order.length || p.roof.style === 'none') return { faces: [] as RoofFace[], boxes: [], top: null as Level | null }
  const top = p.levels[order[order.length - 1]]
  const rooms = findRooms(planOfLevel(top, underlayOf(p, top)))
  const rects = footprint(top, rooms, (x) => x, (y) => y)
  const g = roofGeometry(rects, p.roof.style, top.elevation + top.wallHeight, { pitch: p.roof.pitch, overhang: p.roof.overhang })
  return { ...g, top }
}

const v3 = (q: [number, number, number]): V3 => ({ x: q[0], h: q[1], y: q[2] })

/** Newell normal of a 3D polygon: (x, y, h) */
function normal(pts: V3[]) {
  let nx = 0, ny = 0, nh = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    nx += (a.y - b.y) * (a.h + b.h)
    ny += (a.h - b.h) * (a.x + b.x)
    nh += (a.x - b.x) * (a.y + b.y)
  }
  const L = Math.hypot(nx, ny, nh) || 1
  return { x: nx / L, y: ny / L, h: nh / L }
}

// ------------------------------------------------------------------ painting from the front

interface View {
  /** paper point of a model point */
  proj(q: V3): Pt
  /** how far a point is from the viewer */
  depth(q: V3): number
  /** a face whose normal is n is seen face on (true) or from behind or edge on (false) */
  facing(n: { x: number; y: number; h: number }): boolean
}

const ringOf = (pts: Pt[]): Ring => {
  const r = pts.map((q) => [q.x, q.y] as Pair)
  r.push(r[0])
  return r
}
const areaOf = (r: Pair[]) => Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + q[0] * n[1] - n[0] * q[1] }, 0) / 2)
const inMulti = (q: Pt, m: MultiPolygon) => m.some((poly) => {
  const ring = (r: Ring) => r.map(([x, y]) => ({ x, y }))
  return inRing(q, ring(poly[0])) && !poly.slice(1).some((h) => inRing(q, ring(h)))
})

class Painter {
  covered: MultiPolygon = []
  lines: DLine[] = []
  private items: { depth: number; face?: Face; detail?: Detail }[] = []
  constructor(private v: View) {}
  face(f: Face) {
    if (f.pts.length < 3) return
    this.items.push({ depth: Math.min(...f.pts.map((q) => this.v.depth(q))), face: f })
  }
  detail(d: Detail) { this.items.push({ depth: this.v.depth(d.at) - 0.02, detail: d }) }
  /** cover a region of the paper (cut parts in a section), drawn by the caller */
  cover(poly: Polygon) { this.covered = this.covered.length ? polygonClipping.union(this.covered, poly) : [poly] }
  run() {
    this.items.sort((a, b) => a.depth - b.depth)
    for (const it of this.items) {
      if (it.detail) {
        if (inMulti(this.v.proj(it.detail.at), this.covered)) continue
        for (const [a, b] of it.detail.lines) this.lines.push({ a: this.v.proj(a), b: this.v.proj(b), layer: it.detail.layer, weight: it.detail.weight })
        continue
      }
      const f = it.face!
      const ring = ringOf(f.pts.map((q) => this.v.proj(q)))
      if (areaOf(ring) < 1e-5) continue
      const poly: Polygon = [ring]
      let vis: MultiPolygon
      try { vis = this.covered.length ? polygonClipping.difference(poly, this.covered) : [poly] } catch { vis = [poly] }
      for (const vp of vis) for (const r of vp) for (let i = 0; i + 1 < r.length; i++) {
        const a = r[i], b = r[i + 1]
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4) continue
        this.lines.push({ a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, layer: f.layer, weight: f.weight })
      }
      try { this.cover(poly) } catch { /* a degenerate face: skip */ }
    }
    return this.lines
  }
}

/** keep the part of a polygon at or beyond depth c (Sutherland–Hodgman against one plane) */
function clipBeyond(pts: V3[], depth: (q: V3) => number, c: number): V3[] {
  const out: V3[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const da = depth(a) - c, db = depth(b) - c
    if (da >= 0) out.push(a)
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db)
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, h: a.h + (b.h - a.h) * t })
    }
  }
  return out
}

/** where a polygon crosses depth c: the segment, if any */
function crossing(pts: V3[], depth: (q: V3) => number, c: number): [V3, V3] | null {
  const hits: V3[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const da = depth(a) - c, db = depth(b) - c
    if ((da > 0) !== (db > 0) && da !== db) {
      const t = da / (da - db)
      hits.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, h: a.h + (b.h - a.h) * t })
    }
  }
  return hits.length >= 2 ? [hits[0], hits[1]] : null
}

/** the stretches of a line (from `o`, along unit `r`) inside a polygon (outer ring + holes), as distances along it */
function lineIn(o: Pt, r: Pt, poly: Pt[][]): Pair[] {
  const ts: number[] = []
  for (const ring of poly) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length]
    const ex = b.x - a.x, ey = b.y - a.y
    const den = r.x * ey - r.y * ex
    if (Math.abs(den) < 1e-12) continue
    const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den
    const s = ((a.x - o.x) * r.y - (a.y - o.y) * r.x) / den
    if (s >= 0 && s < 1) ts.push(t)
  }
  ts.sort((a, b) => a - b)
  const out: Pair[] = []
  for (let i = 0; i + 1 < ts.length; i++) {
    const m = (ts[i] + ts[i + 1]) / 2
    if (ts[i + 1] - ts[i] > 1e-4 && inPoly({ x: o.x + r.x * m, y: o.y + r.y * m }, poly)) out.push([ts[i], ts[i + 1]])
  }
  return out
}

// ------------------------------------------------------------------ shared furniture of a view

function finish(d: ViewDrawing, ground: Pair, scale: number) {
  // the ground line, past the building both ways
  d.lines.push({ a: { x: ground[0] - 1.5, y: 0 }, b: { x: ground[1] + 1.5, y: 0 }, layer: 'wall', weight: 'thick' })
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const grow = (q: Pt) => { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
  for (const l of d.lines) { grow(l.a); grow(l.b) }
  for (const poly of d.walls) for (const r of poly) for (const q of r) grow(q)
  d.building = { x0, y0, x1, y1 }
  for (const t of d.texts) { grow({ x: t.p.x - (t.align === 'center' ? mm(20, scale) : 0), y: t.p.y - mm(3, scale) }); grow({ x: t.p.x + (t.align === 'left' ? mm(30, scale) : mm(4, scale)), y: t.p.y + mm(1, scale) }) }
  d.extent = { x0, y0, x1, y1 }
}

/** level markers on the right (finished floor levels, wall plate, ridge) and a height chain on the left */
function levelMarks(d: ViewDrawing, marks: { h: number; label: string }[], box: Box, scale: number) {
  const xr = box.x1 + mm(6, scale), len_ = mm(24, scale), tri = mm(1.6, scale)
  const seen: number[] = []
  for (const m of marks.sort((a, b) => a.h - b.h)) {
    if (seen.some((h) => Math.abs(h - m.h) < mm(4, scale))) continue
    seen.push(m.h)
    const y = -m.h
    d.lines.push({ a: { x: box.x1 + mm(1.5, scale), y }, b: { x: xr + len_, y }, layer: 'dim', weight: 'fine' })
    d.lines.push({ a: { x: xr, y }, b: { x: xr - tri, y: y - tri * 1.2 }, layer: 'dim', weight: 'thin' })
    d.lines.push({ a: { x: xr - tri, y: y - tri * 1.2 }, b: { x: xr + tri, y: y - tri * 1.2 }, layer: 'dim', weight: 'thin' })
    d.lines.push({ a: { x: xr + tri, y: y - tri * 1.2 }, b: { x: xr, y }, layer: 'dim', weight: 'thin' })
    const lvl = m.h === 0 ? '±0.000' : `${m.h > 0 ? '+' : '−'}${Math.abs(m.h).toFixed(3)}`
    d.texts.push({ p: { x: xr + tri * 2, y: y - mm(0.8, scale) }, text: lvl, size: 2.2, align: 'left', layer: 'dim', bold: true })
    d.texts.push({ p: { x: xr + tri * 2, y: y + mm(2.8, scale) }, text: m.label, size: 1.8, align: 'left', layer: 'dim' })
  }
  // floor-to-floor heights on the left
  const xs = box.x0 - mm(8, scale)
  const hs = [...new Set(marks.map((m) => Math.round(m.h * 1000) / 1000))].sort((a, b) => a - b)
  for (let i = 0; i + 1 < hs.length; i++) {
    if (hs[i + 1] - hs[i] < 0.05) continue
    dimension(d, { x: xs, y: -hs[i] }, { x: xs, y: -hs[i + 1] }, { a: { x: box.x0, y: -hs[i] }, b: { x: box.x0, y: -hs[i + 1] } }, scale, true, 0, -1)
  }
}

function levelMarkList(p: Project, roofTop: number | null): { h: number; label: string }[] {
  const marks: { h: number; label: string }[] = []
  const order = shownLevels(p)
  for (const i of order) marks.push({ h: p.levels[i].elevation, label: `FFL ${p.levels[i].name.toUpperCase()}` })
  if (order.length) {
    const top = p.levels[order[order.length - 1]]
    marks.push({ h: top.elevation + top.wallHeight, label: p.roof.style === 'flat' ? 'TOP OF WALL' : 'WALL PLATE' })
  }
  if (roofTop !== null) marks.push({ h: roofTop, label: p.roof.style === 'flat' ? 'TOP OF PARAPET' : p.roof.style === 'shed' ? 'TOP OF ROOF' : 'RIDGE' })
  return marks
}

/** the faces of the boxes of a flat roof */
function boxFaces(b: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }): V3[][] {
  const c = (x: number, h: number, y: number): V3 => ({ x, y, h })
  return [
    [c(b.x0, b.y0, b.z1), c(b.x1, b.y0, b.z1), c(b.x1, b.y1, b.z1), c(b.x0, b.y1, b.z1)], // +y
    [c(b.x1, b.y0, b.z0), c(b.x0, b.y0, b.z0), c(b.x0, b.y1, b.z0), c(b.x1, b.y1, b.z0)], // −y
    [c(b.x1, b.y0, b.z1), c(b.x1, b.y0, b.z0), c(b.x1, b.y1, b.z0), c(b.x1, b.y1, b.z1)], // +x
    [c(b.x0, b.y0, b.z0), c(b.x0, b.y0, b.z1), c(b.x0, b.y1, b.z1), c(b.x0, b.y1, b.z0)], // −x
    [c(b.x0, b.y1, b.z0), c(b.x0, b.y1, b.z1), c(b.x1, b.y1, b.z1), c(b.x1, b.y1, b.z0)], // top
  ]
}

/** a side view: looking along `f` (plan), x on the paper to the viewer's right */
function sideView(f: Pt): View {
  const r = { x: -f.y, y: f.x }
  return {
    proj: (q) => ({ x: q.x * r.x + q.y * r.y, y: -q.h }),
    depth: (q) => q.x * f.x + q.y * f.y,
    facing: (n) => -(n.x * f.x + n.y * f.y) > 0.02,
  }
}

/** put every face of the building (walls, slab edges, roof, openings) into a painter */
function addBuilding(p: Project, v: View, painter: Painter, keep: (pts: V3[]) => V3[] = (x) => x) {
  const order = shownLevels(p)
  const face = (pts: V3[], layer: Layer, weight: Weight, twoSided = false) => {
    const k = keep(pts)
    if (k.length < 3) return
    const n = normal(pts)
    if (v.facing(n) || (twoSided && v.facing({ x: -n.x, y: -n.y, h: -n.h }))) painter.face({ pts: k, layer, weight })
    else if (twoSided) {
      // seen edge on (a roof slope from its gable end): its outline, where nothing nearer hides it
      let near = k[0]
      for (const q of k) if (v.depth(q) < v.depth(near)) near = q
      painter.detail({ at: near, lines: k.map((q, i) => [q, k[(i + 1) % k.length]] as [V3, V3]), weight, layer })
    }
  }
  for (const li of order) {
    const lv = p.levels[li]
    for (const w of wallFaces(lv)) face([{ ...w.a, h: w.h0 }, { ...w.b, h: w.h0 }, { ...w.b, h: w.h1 }, { ...w.a, h: w.h1 }], 'wall', 'medium')
    // the slab's edge under an upper floor
    if (levelBelow(p, li) !== undefined) {
      const t = lv.slab ?? 0.15
      for (const ring of footprintRings(lv.walls)) {
        const r = simplify(ring)
        for (let i = 0; i < r.length; i++) {
          const a = r[i], b = r[(i + 1) % r.length]
          face([{ ...a, h: lv.elevation - t }, { ...b, h: lv.elevation - t }, { ...b, h: lv.elevation }, { ...a, h: lv.elevation }], 'wall', 'medium')
        }
      }
    }
    for (const w of lv.walls) {
      const L = len(w)
      if (L < 0.01) continue
      const nl = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L }
      for (const side of [1, -1]) {
        if (!v.facing({ x: nl.x * side, y: nl.y * side, h: 0 })) continue
        w.openings.forEach((_, k) => {
          for (const d of openingDetail(w, k, side, lv)) {
            const lines = d.lines.map(([a, b]) => [keep([a, b, a]), [a, b]] as const).filter(([k2]) => k2.length >= 2).map(([, ab]) => ab as [V3, V3])
            if (keep([d.at, d.at, d.at]).length) painter.detail({ ...d, lines })
          }
        })
      }
    }
    // stairs: each step a block
    for (const st of lv.stairs ?? []) {
      const sh = stairShape(st, storeyRise(p, li))
      for (const q of sh.steps) {
        const c = q.corners
        for (let i = 0; i < 4; i++) {
          const a = c[i], b = c[(i + 1) % 4]
          face([{ ...a, h: lv.elevation }, { ...b, h: lv.elevation }, { ...b, h: lv.elevation + q.top }, { ...a, h: lv.elevation + q.top }], 'stair', 'thin')
        }
        face(c.map((k) => ({ ...k, h: lv.elevation + q.top })), 'stair', 'thin')
      }
    }
  }
  const roof = roofOf(p)
  for (const f of roof.faces) face(f.pts.map(v3), 'wall', 'medium', true)
  for (const b of roof.boxes) for (const f of boxFaces(b)) face(f, 'wall', 'medium')
  return roof
}

const roofHeight = (roof: ReturnType<typeof roofOf>) => {
  let h = -Infinity
  for (const f of roof.faces) for (const q of f.pts) h = Math.max(h, q[1])
  for (const b of roof.boxes) h = Math.max(h, b.y1)
  return isFinite(h) ? h : null
}

// ------------------------------------------------------------------ elevations

export function elevationDrawing(p: Project, side: Side, o: { scale: number; north: number }): ViewDrawing {
  const n = NORMAL[side], f = { x: -n.x, y: -n.y }
  const v = sideView(f)
  const painter = new Painter(v)
  const roof = addBuilding(p, v, painter)
  const lines = painter.run()
  const d: ViewDrawing = { kind: 'elevation', title: `${compass(n, o.north)} ELEVATION`, walls: [], lines, arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 0, y1: 0 }, extent: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  const xs = lines.map((l) => [l.a.x, l.b.x]).flat()
  const ground: Pair = xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, 1]
  const box = { x0: ground[0], x1: ground[1], y0: 0, y1: 0 }
  levelMarks(d, levelMarkList(p, roofHeight(roof)), box, o.scale)
  finish(d, ground, o.scale)
  return d
}

// ------------------------------------------------------------------ sections

export interface Cut { id: string; /** plan points the cut line runs between (past the building) */ a: Pt; b: Pt; /** the way the section looks */ look: Pt }

/**
 * Two cuts across the ground floor: A–A running across the sheet, looking up it, and B–B
 * running down it, looking left. Each avoids running along a wall and goes through a stair
 * where it can.
 */
export function sectionCuts(p: Project): Cut[] {
  const order = shownLevels(p)
  if (!order.length) return []
  const g = p.levels[order[0]]
  const xs = g.walls.flatMap((w) => [w.a.x, w.b.x]), ys = g.walls.flatMap((w) => [w.a.y, w.b.y])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const stairs = order.flatMap((i) => (p.levels[i].stairs ?? []).map((st) => ({ st, sh: stairShape(st, storeyRise(p, i)) })))
  const pick = (lo: number, hi: number, along: 'x' | 'y') => {
    const mid = (lo + hi) / 2
    let best = mid, score = -Infinity
    for (let c = lo + 0.6; c <= hi - 0.6; c += 0.05) {
      // a wall running along the cut: avoid
      const onWall = order.some((i) => p.levels[i].walls.some((w) => {
        const par = along === 'x' ? Math.abs(w.a.y - w.b.y) < 0.05 : Math.abs(w.a.x - w.b.x) < 0.05
        const at = along === 'x' ? (w.a.y + w.b.y) / 2 : (w.a.x + w.b.x) / 2
        return par && Math.abs(at - c) < w.t / 2 + 0.25
      }))
      if (onWall) continue
      // through a stair, along its run
      const throughStair = stairs.some(({ st, sh }) => {
        const runsAlong = along === 'x' ? Math.abs(Math.cos(st.dir)) > 0.7 : Math.abs(Math.sin(st.dir)) > 0.7
        const vs = sh.outline.map((q) => (along === 'x' ? q.y : q.x))
        return runsAlong && c > Math.min(...vs) + 0.15 && c < Math.max(...vs) - 0.15
      })
      const s = (throughStair ? 100 : 0) - Math.abs(c - mid)
      if (s > score) { score = s; best = c }
    }
    return best
  }
  const ya = pick(y0, y1, 'x'), xb = pick(x0, x1, 'y')
  const m = 1.2
  return [
    { id: 'A', a: { x: x0 - m, y: ya }, b: { x: x1 + m, y: ya }, look: { x: 0, y: -1 } },
    { id: 'B', a: { x: xb, y: y1 + m }, b: { x: xb, y: y0 - m }, look: { x: -1, y: 0 } },
  ]
}

export function sectionDrawing(p: Project, cut: Cut, o: { scale: number }): ViewDrawing {
  const f = cut.look
  const v = sideView(f)
  const c = cut.a.x * f.x + cut.a.y * f.y
  const r = { x: -f.y, y: f.x }
  // a point on the cut line at paper x = t
  const base = { x: f.x * c, y: f.y * c }
  const at = (t: number): Pt => ({ x: base.x + r.x * t, y: base.y + r.y * t })
  const painter = new Painter(v)
  const d: ViewDrawing = { kind: 'section', title: `SECTION ${cut.id}–${cut.id}`, walls: [], lines: [], arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 0, y1: 0 }, extent: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  const solid = (t0: number, t1: number, h0: number, h1: number) => {
    if (t1 - t0 < 1e-4 || h1 - h0 < 1e-4) return
    const ring = [{ x: t0, y: -h0 }, { x: t1, y: -h0 }, { x: t1, y: -h1 }, { x: t0, y: -h1 }, { x: t0, y: -h0 }]
    d.walls.push([ring])
    painter.cover([ring.map((q) => [q.x, q.y] as Pair)])
  }
  const order = shownLevels(p)
  let gx0 = Infinity, gx1 = -Infinity
  for (const li of order) {
    const lv = p.levels[li]
    const H = lv.wallHeight, z = lv.elevation
    // walls cut: solid, less the openings the cut goes through
    for (const poly of wallOutlines(lv.walls, { solid: true })) {
      for (const [t0, t1] of lineIn(base, r, poly)) {
        gx0 = Math.min(gx0, t0); gx1 = Math.max(gx1, t1)
        const m = at((t0 + t1) / 2)
        const w = lv.walls.find((x) => {
          const L = len(x)
          if (L < 0.01) return false
          const s = ((m.x - x.a.x) * (x.b.x - x.a.x) + (m.y - x.a.y) * (x.b.y - x.a.y)) / L
          const dd = Math.abs(((m.x - x.a.x) * (x.b.y - x.a.y) - (m.y - x.a.y) * (x.b.x - x.a.x)) / L)
          return s > -0.01 && s < L + 0.01 && dd <= x.t / 2 + 0.01
        })
        const s = w ? ((m.x - w.a.x) * (w.b.x - w.a.x) + (m.y - w.a.y) * (w.b.y - w.a.y)) / len(w) : -1
        const op = w?.openings.find((q) => Math.abs(s - q.at) < q.w / 2)
        if (!op) { solid(t0, t1, z, z + H); continue }
        const head = Math.min(H - 0.05, op.head ?? DEFAULTS.head)
        const sill = op.kind === 'door' ? 0 : Math.max(0, Math.min(head - 0.3, op.sill ?? DEFAULTS.sill))
        solid(t0, t1, z + head, z + H)
        if (sill > 0) solid(t0, t1, z, z + sill)
        // the frame and glass (or door leaf) in the cut
        const tm = (t0 + t1) / 2
        d.lines.push({ a: { x: t0, y: -(z + sill) }, b: { x: t1, y: -(z + sill) }, layer: 'window', weight: 'thin' })
        d.lines.push({ a: { x: tm - 0.02, y: -(z + sill) }, b: { x: tm - 0.02, y: -(z + head) }, layer: op.kind === 'door' ? 'door' : 'window', weight: 'thin' })
        d.lines.push({ a: { x: tm + 0.02, y: -(z + sill) }, b: { x: tm + 0.02, y: -(z + head) }, layer: op.kind === 'door' ? 'door' : 'window', weight: 'thin' })
      }
    }
    // floor slabs cut: the ground slab, and under each upper floor (open where a stair comes up)
    const below = levelBelow(p, li)
    const t = below === undefined ? 0.15 : lv.slab ?? 0.15
    const holes = below === undefined ? [] : (p.levels[below].stairs ?? []).map((st) => [stairShape(st, storeyRise(p, below)).outline])
    for (const ring of footprintRings(lv.walls)) {
      for (const [t0, t1] of lineIn(base, r, [ring])) {
        let parts: Pair[] = [[t0, t1]]
        for (const hole of holes) for (const [h0, h1] of lineIn(base, r, hole)) parts = parts.flatMap(([a, b]) => (h1 <= a || h0 >= b ? [[a, b] as Pair] : [[a, Math.max(a, h0)] as Pair, [Math.min(b, h1), b] as Pair]).filter(([x, y]) => y - x > 1e-3))
        for (const [a, b] of parts) solid(a, b, z - t, z)
      }
    }
    // stairs cut
    for (const st of lv.stairs ?? []) {
      const sh = stairShape(st, storeyRise(p, li))
      for (const q of sh.steps) for (const [t0, t1] of lineIn(base, r, [q.corners])) solid(t0, t1, z, z + q.top)
    }
    // room names where the cut goes through a room
    const rooms = findRooms(planOfLevel(lv, underlayOf(p, lv)))
    for (const room of rooms) {
      if (!room.labelId) continue
      let best: Pair | null = null
      for (const rc of room.rects) {
        const poly = [[{ x: rc.x, y: rc.y }, { x: rc.x + rc.w, y: rc.y }, { x: rc.x + rc.w, y: rc.y + rc.h }, { x: rc.x, y: rc.y + rc.h }]]
        for (const iv of lineIn(base, r, poly)) if (!best || iv[1] - iv[0] > best[1] - best[0]) best = iv
      }
      if (best && best[1] - best[0] > 1.2) d.texts.push({ p: { x: (best[0] + best[1]) / 2, y: -(z + 0.3) }, text: room.name.toUpperCase(), size: 2.2, align: 'center', layer: 'room', bold: true })
    }
  }
  // the roof cut
  const roof = roofOf(p)
  for (const fc of roof.faces) {
    const s = crossing(fc.pts.map(v3), v.depth, c)
    if (!s) continue
    const a = v.proj(s[0]), b = v.proj(s[1])
    d.lines.push({ a, b, layer: 'wall', weight: 'thick' })
    // the covering's underside (purlins and truss top chord, about 150 mm)
    if (fc.kind === 'roof') {
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1
      const nx = -dy / L, ny = dx / L, k = ny < 0 ? -0.15 : 0.15
      d.lines.push({ a: { x: a.x + nx * k, y: a.y + ny * k }, b: { x: b.x + nx * k, y: b.y + ny * k }, layer: 'wall', weight: 'thin' })
    }
  }
  for (const b of roof.boxes) {
    const pts = boxFaces(b)[4]
    for (const [t0, t1] of lineIn(base, r, [pts.map((q) => ({ x: q.x, y: q.y }))])) solid(t0, t1, b.y0, b.y1)
  }
  // a ceiling under a sloping roof, at the wall plate
  if (roof.top && p.roof.style !== 'flat') {
    for (const ring of footprintRings(roof.top.walls)) for (const [t0, t1] of lineIn(base, r, [ring])) {
      const h = roof.top.elevation + roof.top.wallHeight
      d.lines.push({ a: { x: t0, y: -h }, b: { x: t1, y: -h }, layer: 'wall', weight: 'thin' })
    }
  }
  // what is seen beyond the cut
  addBuilding(p, v, painter, (pts) => clipBeyond(pts, v.depth, c + 0.001))
  d.lines.push(...painter.run())
  const ground: Pair = isFinite(gx0) ? [gx0, gx1] : [0, 1]
  levelMarks(d, levelMarkList(p, roofHeight(roof)), { x0: ground[0], x1: ground[1], y0: 0, y1: 0 }, o.scale)
  finish(d, ground, o.scale)
  return d
}

// ------------------------------------------------------------------ roof plan

export function roofPlanDrawing(p: Project, o: { scale: number }): ViewDrawing | null {
  const roof = roofOf(p)
  if (!roof.top || (!roof.faces.length && !roof.boxes.length)) return null
  const v: View = { proj: (q) => ({ x: q.x, y: q.y }), depth: (q) => -q.h, facing: (n) => n.h > 0.02 }
  const painter = new Painter(v)
  for (const f of roof.faces) { const pts = f.pts.map(v3); if (v.facing(normal(pts))) painter.face({ pts, layer: 'wall', weight: 'medium' }) }
  for (const b of roof.boxes) for (const f of boxFaces(b)) if (v.facing(normal(f))) painter.face({ pts: f, layer: 'wall', weight: 'medium' })
  const d: ViewDrawing = { kind: 'roof', title: 'ROOF PLAN', walls: [], lines: painter.run(), arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 0, y1: 0 }, extent: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  // the walls below, dashed
  for (const ring of footprintRings(roof.top.walls)) {
    const r = simplify(ring)
    for (let i = 0; i < r.length; i++) d.lines.push({ a: r[i], b: r[(i + 1) % r.length], layer: 'wall', weight: 'thin', dash: true })
  }
  const pitch = roofPitch(p.roof.style, { pitch: p.roof.pitch }), oh = roofOverhang({ overhang: p.roof.overhang })
  const sc = (x: number) => mm(x, o.scale)
  // falls: an arrow down each slope with its pitch
  for (const f of roof.faces) {
    if (f.kind !== 'roof') continue
    const pts = f.pts.map(v3)
    const n = normal(pts)
    const hl = Math.hypot(n.x, n.y)
    if (hl < 0.05) continue
    const dir = { x: n.x / hl, y: n.y / hl }
    const c = { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length }
    const L = sc(9)
    const a = { x: c.x - dir.x * L / 2, y: c.y - dir.y * L / 2 }, b = { x: c.x + dir.x * L / 2, y: c.y + dir.y * L / 2 }
    d.lines.push({ a, b, layer: 'dim', weight: 'thin' })
    const ah = sc(1.8), ang = Math.atan2(dir.y, dir.x)
    for (const s of [-0.4, 0.4]) d.lines.push({ a: { x: b.x - ah * Math.cos(ang + s), y: b.y - ah * Math.sin(ang + s) }, b, layer: 'dim', weight: 'thin' })
    let rot = ang
    if (rot > Math.PI / 2 + 1e-6) rot -= Math.PI
    else if (rot <= -Math.PI / 2 + 1e-6) rot += Math.PI
    d.texts.push({ p: { x: c.x - Math.sin(rot) * sc(1.5), y: c.y + Math.cos(rot) * -sc(1.5) }, text: `${pitch}°`, size: 2, align: 'center', layer: 'dim', rot })
  }
  if (p.roof.style === 'flat') {
    const xs = roof.boxes.flatMap((b) => [b.x0, b.x1]), ys = roof.boxes.flatMap((b) => [b.z0, b.z1])
    d.texts.push({ p: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }, text: 'FLAT ROOF SLAB WITH PARAPET', size: 2.5, align: 'center', layer: 'room', bold: true })
  }
  // the ridge level
  let ridge: { a: V3; b: V3 } | null = null
  for (const f of roof.faces) {
    const pts = f.pts.map(v3)
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length]
      if (Math.abs(a.h - b.h) < 1e-6 && Math.hypot(a.x - b.x, a.y - b.y) > 0.3 && (!ridge || a.h > ridge.a.h + 1e-6)) ridge = { a, b }
    }
  }
  if (ridge && p.roof.style !== 'flat') d.texts.push({ p: { x: (ridge.a.x + ridge.b.x) / 2, y: (ridge.a.y + ridge.b.y) / 2 - sc(1.5) }, text: `RIDGE +${ridge.a.h.toFixed(3)}`, size: 1.8, align: 'center', layer: 'dim' })
  // overall eaves size and the overhang
  const xs = d.lines.filter((l) => !l.dash && l.layer === 'wall').flatMap((l) => [l.a.x, l.b.x]), ys = d.lines.filter((l) => !l.dash && l.layer === 'wall').flatMap((l) => [l.a.y, l.b.y])
  const ex0 = Math.min(...xs), ex1 = Math.max(...xs), ey0 = Math.min(...ys), ey1 = Math.max(...ys)
  const gap = sc(10)
  dimension(d, { x: ex0, y: ey1 + gap }, { x: ex1, y: ey1 + gap }, { a: { x: ex0, y: ey1 }, b: { x: ex1, y: ey1 } }, o.scale, false, 0, 1)
  dimension(d, { x: ex1 + gap, y: ey0 }, { x: ex1 + gap, y: ey1 }, { a: { x: ex1, y: ey0 }, b: { x: ex1, y: ey1 } }, o.scale, true, 0, 1)
  if (p.roof.style !== 'flat') {
    const wallBottom = Math.max(...footprintRings(roof.top.walls).flat().map((q) => q.y))
    dimension(d, { x: ex0 - gap, y: wallBottom }, { x: ex0 - gap, y: wallBottom + oh }, { a: { x: ex0 + oh, y: wallBottom }, b: { x: ex0, y: wallBottom + oh } }, o.scale, true, 0, -1)
  }
  d.note = p.roof.style === 'flat' ? 'Flat concrete roof slab with a 450 mm parapet' : `${p.roof.style === 'hip' ? 'Hipped' : p.roof.style === 'gable' ? 'Gable' : 'Mono-pitch'} roof, pitch ${pitch}°, eaves overhang ${Math.round(oh * 1000)} mm`
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const grow = (q: Pt) => { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
  for (const l of d.lines) { grow(l.a); grow(l.b) }
  d.building = { x0: ex0, y0: ey0, x1: ex1, y1: ey1 }
  for (const t of d.texts) grow(t.p)
  d.extent = { x0: x0 - sc(4), y0: y0 - sc(4), x1: x1 + sc(4), y1: y1 + sc(4) }
  return d
}

/** draw section cut marks on a plan: the line, thick ends, and the letter with the way it looks */
export function cutMarks(d: PlanDrawing, cuts: Cut[], scale: number) {
  const box = { ...d.extent }
  for (const k0 of cuts) {
    const L = Math.hypot(k0.b.x - k0.a.x, k0.b.y - k0.a.y)
    const u = { x: (k0.b.x - k0.a.x) / L, y: (k0.b.y - k0.a.y) / L }
    // carry the line out past the dimensions, so the marks stand clear of them
    const reach = (p: Pt, s: number) => {
      const tx = u.x ? ((s * u.x > 0 ? box.x1 : box.x0) - p.x) / (u.x * s) : Infinity
      const ty = u.y ? ((s * u.y > 0 ? box.y1 : box.y0) - p.y) / (u.y * s) : Infinity
      const t = Math.max(0, Math.min(tx, ty)) + mm(4, scale)
      return { x: p.x + u.x * s * t, y: p.y + u.y * s * t }
    }
    const k = { ...k0, a: reach(k0.a, -1), b: reach(k0.b, 1) }
    d.lines.push({ a: k.a, b: k.b, layer: 'dim', weight: 'fine', dash: true })
    const e = mm(6, scale), rr = mm(3, scale)
    for (const [p, s] of [[k.a, 1], [k.b, -1]] as const) {
      d.lines.push({ a: p, b: { x: p.x + u.x * e * s, y: p.y + u.y * e * s }, layer: 'dim', weight: 'thick' })
      const c = { x: p.x - u.x * rr * s, y: p.y - u.y * rr * s }
      d.arcs.push({ c, r: rr, a0: 0, sweep: Math.PI * 2, layer: 'dim', weight: 'thin' })
      // the arrow: the way the section looks
      const t = { x: c.x + k.look.x * rr * 1.9, y: c.y + k.look.y * rr * 1.9 }
      const side = { x: -k.look.y * rr * 0.7, y: k.look.x * rr * 0.7 }
      d.lines.push({ a: { x: c.x + k.look.x * rr + side.x, y: c.y + k.look.y * rr + side.y }, b: t, layer: 'dim', weight: 'thin' })
      d.lines.push({ a: { x: c.x + k.look.x * rr - side.x, y: c.y + k.look.y * rr - side.y }, b: t, layer: 'dim', weight: 'thin' })
      d.texts.push({ p: { x: c.x, y: c.y + mm(1.1, scale) }, text: k.id, size: 3, align: 'center', layer: 'dim', bold: true })
    }
    for (const q of [k.a, k.b]) {
      const x0 = q.x - mm(10, scale), x1 = q.x + mm(10, scale), y0 = q.y - mm(10, scale), y1 = q.y + mm(10, scale)
      d.extent = { x0: Math.min(d.extent.x0, x0), y0: Math.min(d.extent.y0, y0), x1: Math.max(d.extent.x1, x1), y1: Math.max(d.extent.y1, y1) }
    }
  }
}
