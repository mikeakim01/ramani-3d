/**
 * Planning and building rule checks for Tanzanian urban plots (Dar es Salaam councils).
 *
 * Standards:
 *   - Urban Planning (Planning Space Standards) Regulations, 2018 (GN No. 93 of 2018),
 *     Schedule, item 1(a): detached houses and maisonettes by density: plot coverage,
 *     plot ratio, storeys and minimum setbacks (front, sides, rear).
 *   - Urban Planning (Building) Regulations, 2018 (GN No. 80 of 2018):
 *       reg. 72: a quarter of each room's walls on the outside or on an open court;
 *       reg. 73: main buildings at least 1.5 m from side boundaries;
 *       reg. 75: living and sleeping rooms at least 3.0 m high and 9.0 m²;
 *       reg. 76: doors and windows to the open air of at least one-eighth of the floor area;
 *       reg. 78: closets and latrines well ventilated and lit;
 *       ground floor at least 30 cm above the ground.
 *
 * The plot is a rectangle on the road side of the house, placed by its distances from the
 * house. Every finding says which rule it comes from; the planning authority's own
 * conditions for the plot (on the title deed or the planning scheme) come first.
 */
import polygonClipping, { type Polygon } from 'polygon-clipping'
import type { Project } from '../model'
import type { Pt, Room } from '../types'
import { DEFAULTS } from '../types'
import { len } from '../geometry'
import { findRooms, planOfLevel } from '../rooms'
import { externalWalls, footprintRings, levelsByHeight, underlayOf } from '../build/levels'

export type Density = 'high' | 'medium' | 'low' | 'superlow' | 'custom'
export type Side = 'down' | 'up' | 'left' | 'right'

export interface Standard { label: string; plot: string; front: number; side: number; rear: number; coverage: number; ratio: number; storeys: number }
const GN93 = 'Urban Planning (Planning Space Standards) Regulations, 2018 (GN 93), Schedule 1(a)'
export const DENSITIES: Record<Exclude<Density, 'custom'>, Standard> = {
  high: { label: 'High density', plot: '301–600 m²', front: 5, side: 1.5, rear: 3, coverage: 60, ratio: 2.0, storeys: 6 },
  medium: { label: 'Medium density', plot: '601–800 m²', front: 7, side: 2, rear: 4, coverage: 55, ratio: 1.5, storeys: 6 },
  low: { label: 'Low density', plot: '801–1,200 m²', front: 10, side: 2.5, rear: 5, coverage: 50, ratio: 1.0, storeys: 6 },
  superlow: { label: 'Super low density', plot: '1,201–2,000 m²', front: 12, side: 3, rear: 5.5, coverage: 45, ratio: 0.7, storeys: 6 },
}

export const COUNCILS = ['Dar es Salaam City Council (Ilala)', 'Kinondoni Municipal Council', 'Ubungo Municipal Council', 'Temeke Municipal Council', 'Kigamboni Municipal Council']

export interface Site {
  /** plot frontage (along the road) and depth, m */
  width: number
  depth: number
  /** the side of the plan the road is on */
  front: Side
  /** distance from the plot's left boundary (seen from the road) and its front boundary to the house, m */
  offsetSide: number
  offsetFront: number
  density: Density
  /** the standard when density is 'custom' (from the plot's own conditions) */
  custom?: Partial<Standard>
  /** ground floor above the ground, m */
  plinth: number
  council: string
  plotNo: string
  block: string
  area: string
  owner: string
  titleNo: string
  roadName: string
  roadWidth: number
  /** neighbouring plots' numbers, for the location plan */
  neighbours: { left: string; right: string; rear: string; across: string }
  latitude: string
  longitude: string
  architect: string
  architectReg: string
  /** false until the user has entered the plot: the checks then say it is assumed */
  entered: boolean
}

const F: Record<Side, Pt> = { down: { x: 0, y: -1 }, up: { x: 0, y: 1 }, left: { x: 1, y: 0 }, right: { x: -1, y: 0 } }
/** into the plot from the road (f) and along the road to the right, seen from it (r) */
export const axes = (front: Side) => { const f = F[front]; return { f, r: { x: -f.y, y: f.x } } }

/** the outline of the house on the ground (every floor's walls) */
export function houseRings(p: Project): Pt[][] {
  const order = levelsByHeight(p).filter((i) => p.levels[i].walls.length)
  const rings = order.flatMap((i) => footprintRings(p.levels[i].walls))
  if (rings.length < 2) return rings
  const polys: Polygon[] = rings.map((r) => [[...r.map((q) => [q.x, q.y] as [number, number]), [r[0].x, r[0].y]]])
  return polygonClipping.union(polys[0], ...polys.slice(1)).map((poly) => poly[0].map(([x, y]) => ({ x, y })))
}

/** the house's extent along the road (u) and into the plot (v) */
function extent(p: Project, front: Side) {
  const { f, r } = axes(front)
  const pts = houseRings(p).flat()
  if (!pts.length) return null
  const us = pts.map((q) => q.x * r.x + q.y * r.y), vs = pts.map((q) => q.x * f.x + q.y * f.y)
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) }
}

/** the standard that applies */
export function standardOf(s: Site): Standard {
  const base = DENSITIES[s.density === 'custom' ? 'high' : s.density]
  return s.density === 'custom' ? { ...base, label: 'The plot’s own conditions', ...s.custom } : base
}

/** a plot that fits the house with a little more than the setbacks, until the real one is entered */
export function defaultSite(p: Project): Site {
  const front: Side = 'down'
  const e = extent(p, front)
  const st = DENSITIES.high
  const bw = e ? e.u1 - e.u0 : 12, bd = e ? e.v1 - e.v0 : 10
  const width = Math.ceil(bw + 2 * (st.side + 1)), depth = Math.ceil(bd + st.front + 1 + st.rear + 1)
  return {
    width, depth, front, offsetSide: (width - bw) / 2, offsetFront: st.front + 1, density: 'high', plinth: 0.45,
    council: COUNCILS[1], plotNo: '', block: '', area: '', owner: '', titleNo: '', roadName: '', roadWidth: 8,
    neighbours: { left: '', right: '', rear: '', across: '' }, latitude: '', longitude: '', architect: '', architectReg: '', entered: false,
  }
}

export const siteOf = (p: Project): Site => ({ ...defaultSite(p), ...p.site, neighbours: { ...defaultSite(p).neighbours, ...p.site?.neighbours } })

/** the plot's corners on the plan: front-left, front-right, rear-right, rear-left */
export function plotCorners(p: Project, s: Site): Pt[] {
  const { f, r } = axes(s.front)
  const e = extent(p, s.front) ?? { u0: 0, u1: 0, v0: 0, v1: 0 }
  const u0 = e.u0 - s.offsetSide, v0 = e.v0 - s.offsetFront
  const P = (u: number, v: number): Pt => ({ x: r.x * u + f.x * v, y: r.y * u + f.y * v })
  return [P(u0, v0), P(u0 + s.width, v0), P(u0 + s.width, v0 + s.depth), P(u0, v0 + s.depth)]
}

/** the building lines: the plot less the required setbacks */
export function buildingLine(p: Project, s: Site): Pt[] {
  const st = standardOf(s)
  const side = Math.max(st.side, 1.5)
  const [fl, fr, rr, rl] = plotCorners(p, s)
  const { f, r } = axes(s.front)
  const mv = (q: Pt, du: number, dv: number): Pt => ({ x: q.x + r.x * du + f.x * dv, y: q.y + r.y * du + f.y * dv })
  return [mv(fl, side, st.front), mv(fr, -side, st.front), mv(rr, -side, -st.rear), mv(rl, side, -st.rear)]
}

export interface Setbacks { front: number; rear: number; left: number; right: number }
export function setbacks(p: Project, s: Site): Setbacks | null {
  const e = extent(p, s.front)
  if (!e) return null
  return { front: s.offsetFront, rear: s.depth - s.offsetFront - (e.v1 - e.v0), left: s.offsetSide, right: s.width - s.offsetSide - (e.u1 - e.u0) }
}

// ------------------------------------------------------------------ findings

export type Status = 'pass' | 'fail' | 'warn' | 'info'
export interface Finding {
  id: string
  group: 'Plot' | 'Rooms' | 'Floors'
  status: Status
  title: string
  detail: string
  cite: string
  /** where to show it on the plan */
  level?: number
  room?: { rects: Room['rects']; label: Pt }
  side?: { a: Pt; b: Pt }
}

const fmt = (v: number, d = 1) => v.toFixed(d)
const HABITABLE = new Set(['living', 'bedroom', 'dining', 'office'])
const GN80 = 'Urban Planning (Building) Regulations, 2018 (GN 80)'

const ringArea = (r: Pt[]) => Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + q.x * n.y - n.x * q.y }, 0) / 2)
const inRing = (q: Pt, ring: Pt[]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
const inRects = (q: Pt, rects: Room['rects']) => rects.some((r) => q.x >= r.x && q.x <= r.x + r.w && q.y >= r.y && q.y <= r.y + r.h)

/** the outline of a room's cells */
function roomOutline(rects: Room['rects']): Pt[][] {
  if (!rects.length) return []
  const polys: Polygon[] = rects.map((q) => [[[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h], [q.x, q.y]]])
  return polygonClipping.union(polys[0], ...polys.slice(1)).flatMap((poly) => poly.map((r) => r.slice(0, -1).map(([x, y]) => ({ x, y }))))
}

export function checkProject(p: Project): Finding[] {
  const s = siteOf(p)
  const st = standardOf(s)
  const out: Finding[] = []
  const order = levelsByHeight(p).filter((i) => p.levels[i].walls.length)
  if (!order.length) return out
  const ground = order[0]
  const assumed = s.entered ? '' : ' (plot not entered yet: an assumed plot is used)'

  // ---------------- plot
  const sb = setbacks(p, s)!
  const corners = plotCorners(p, s)
  const sideLine = (k: 'front' | 'right' | 'rear' | 'left') => {
    const [a, b] = k === 'front' ? [corners[0], corners[1]] : k === 'right' ? [corners[1], corners[2]] : k === 'rear' ? [corners[2], corners[3]] : [corners[3], corners[0]]
    return { a, b }
  }
  const need = { front: st.front, rear: st.rear, left: Math.max(st.side, 1.5), right: Math.max(st.side, 1.5) }
  for (const k of ['front', 'left', 'right', 'rear'] as const) {
    const ok = sb[k] >= need[k] - 1e-6
    out.push({
      id: `setback-${k}`, group: 'Plot', status: ok ? 'pass' : 'fail',
      title: `${k[0].toUpperCase()}${k.slice(1)} setback ${fmt(sb[k])} m${ok ? '' : `, needs ${fmt(need[k])} m`}`,
      detail: `${st.label}: at least ${fmt(need[k])} m from the ${k === 'front' ? 'front (road)' : k === 'rear' ? 'rear' : `${k} side`} boundary to the house${assumed}.`,
      cite: k === 'left' || k === 'right' ? `${GN93}; ${GN80}, reg. 73` : GN93, level: ground, side: sideLine(k),
    })
  }
  const plotArea = s.width * s.depth
  const rings = houseRings(p)
  const covered = rings.reduce((t, r) => t + ringArea(r), 0)
  const cov = (covered / plotArea) * 100
  out.push({ id: 'coverage', group: 'Plot', status: cov <= st.coverage + 1e-6 ? 'pass' : 'fail', title: `Plot coverage ${fmt(cov)}%${cov <= st.coverage ? '' : `, over ${st.coverage}%`}`, detail: `The house covers ${fmt(covered)} m² of a ${fmt(plotArea, 0)} m² plot; ${st.label.toLowerCase()} allows ${st.coverage}%${assumed}.`, cite: GN93, level: ground })
  const gfa = order.reduce((t, i) => t + footprintRings(p.levels[i].walls).reduce((u, r) => u + ringArea(r), 0), 0)
  const ratio = gfa / plotArea
  out.push({ id: 'ratio', group: 'Plot', status: ratio <= st.ratio + 1e-6 ? 'pass' : 'fail', title: `Plot ratio ${fmt(ratio, 2)}${ratio <= st.ratio ? '' : `, over ${fmt(st.ratio, 1)}`}`, detail: `Floor area on all floors ${fmt(gfa)} m² over a ${fmt(plotArea, 0)} m² plot; the most allowed is ${fmt(st.ratio, 1)}${assumed}.`, cite: GN93 })
  const storeys = order.length
  out.push({ id: 'storeys', group: 'Plot', status: storeys <= 4 ? 'pass' : storeys <= st.storeys ? 'warn' : 'fail', title: `${storeys} storey${storeys === 1 ? '' : 's'}`, detail: storeys <= 4 ? `Within the 4–6 storeys allowed for detached houses.` : `Detached houses may have 4 to 6 storeys depending on the area's planning scheme: check it.`, cite: GN93 })
  out.push({ id: 'plinth', group: 'Floors', status: s.plinth >= 0.3 - 1e-6 ? 'pass' : 'fail', title: `Ground floor ${Math.round(s.plinth * 100)} cm above the ground`, detail: 'The ground floor must be at least 30 cm above the ground next to the building.', cite: `${GN80}, floor level`, level: ground })
  if (s.plotNo === '' || s.council === '') out.push({ id: 'details', group: 'Plot', status: 'info', title: 'Plot number and council not entered', detail: 'Enter the plot, block, area and council (Site) for the title blocks, the site plan and the location plan.', cite: '' })

  // ---------------- floors and rooms
  for (const li of order) {
    const lv = p.levels[li]
    const H = lv.wallHeight
    const rooms = findRooms(planOfLevel(lv, underlayOf(p, lv)))
    const floorName = lv.name || `Level ${li + 1}`
    const habitable = rooms.filter((r) => HABITABLE.has(r.type))
    if (habitable.length) out.push({ id: `height-${li}`, group: 'Floors', status: H >= 3.0 - 1e-6 ? 'pass' : 'fail', title: `${floorName}: rooms ${fmt(H, 2)} m high${H >= 3 ? '' : ', need 3.0 m'}`, detail: 'Living and sleeping rooms must be at least 3.0 m from floor to ceiling.', cite: `${GN80}, reg. 75(1)`, level: li })
    // openings to the outside, and which room each one serves
    const ext = new Set(externalWalls(lv.walls).map((w) => w.id))
    const outerRings = footprintRings(lv.walls)
    const openTo = new Map<string, { area: number; windows: number }>()
    for (const w of lv.walls) {
      if (!ext.has(w.id)) continue
      const L = len(w)
      if (L < 0.01) continue
      const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }, n = { x: -u.y, y: u.x }
      for (const o of w.openings) {
        const head = Math.min(H - 0.05, o.head ?? DEFAULTS.head)
        const sill = o.kind === 'door' ? 0 : Math.max(0, Math.min(head - 0.3, o.sill ?? DEFAULTS.sill))
        const c = { x: w.a.x + u.x * o.at, y: w.a.y + u.y * o.at }
        for (const side of [1, -1]) {
          const q = { x: c.x + n.x * side * (w.t / 2 + 0.25), y: c.y + n.y * side * (w.t / 2 + 0.25) }
          const room = rooms.find((r) => inRects(q, r.rects))
          if (!room) continue
          const e = openTo.get(room.id) ?? { area: 0, windows: 0 }
          e.area += o.w * (head - sill)
          if (o.kind === 'window') e.windows++
          openTo.set(room.id, e)
        }
      }
    }
    for (const r of rooms) {
      if (!r.labelId) continue
      const name = r.name
      const mark = { rects: r.rects, label: r.centroid }
      if (HABITABLE.has(r.type)) {
        const okA = r.area >= 9.0 - 1e-6
        out.push({ id: `area-${r.id}`, group: 'Rooms', status: okA ? 'pass' : 'fail', title: `${name} ${fmt(r.area)} m²${okA ? '' : ', needs 9.0 m²'}`, detail: `${floorName}. Living and sleeping rooms need at least 9.0 m² of floor${r.type === 'bedroom' ? ', and 4.65 m² for each person sleeping there' : ''}.`, cite: `${GN80}, reg. 75`, level: li, room: mark })
        const op = openTo.get(r.id)?.area ?? 0
        const okL = op >= r.area / 8 - 1e-6
        out.push({ id: `light-${r.id}`, group: 'Rooms', status: okL ? 'pass' : 'fail', title: `${name}: openings ${fmt(op, 2)} m²${okL ? '' : `, need ${fmt(r.area / 8, 2)} m²`}`, detail: `${floorName}. Doors and windows to the open air of at least one-eighth of the floor (${fmt(r.area)} m² ÷ 8).`, cite: `${GN80}, reg. 76`, level: li, room: mark })
        // a quarter of the room's walls on the outside
        let extLen = 0, per = 0
        for (const ring of roomOutline(r.rects)) for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length]
          const L = Math.hypot(b.x - a.x, b.y - a.y)
          per += L
          const k = Math.max(1, Math.round(L / 0.25))
          for (let j = 0; j < k; j++) {
            const t = (j + 0.5) / k
            const m = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
            // step out across the wall: outside the building means an external wall
            const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L
            const out1 = { x: m.x + nx * 0.6, y: m.y + ny * 0.6 }, out2 = { x: m.x - nx * 0.6, y: m.y - ny * 0.6 }
            const q = inRects(out1, r.rects) ? out2 : out1
            if (!outerRings.some((ring2) => inRing(q, ring2))) extLen += L / k
          }
        }
        const share = per > 0 ? extLen / per : 0
        out.push({ id: `outside-${r.id}`, group: 'Rooms', status: share >= 0.25 - 1e-6 ? 'pass' : 'fail', title: `${name}: ${Math.round(share * 100)}% of its walls outside${share >= 0.25 ? '' : ', needs 25%'}`, detail: `${floorName}. At least a quarter of each room's walls must be external walls or face an open court.`, cite: `${GN80}, reg. 72`, level: li, room: mark })
      } else if (r.type === 'bath') {
        const w = openTo.get(r.id)?.windows ?? 0
        out.push({ id: `wc-${r.id}`, group: 'Rooms', status: w > 0 ? 'pass' : 'fail', title: `${name}: ${w ? 'window to the outside' : 'no window to the outside'}`, detail: `${floorName}. Bathrooms and WCs must be well ventilated and lit${w ? '' : ': add a window, or a ventilation duct the council accepts'}.`, cite: `${GN80}, reg. 78`, level: li, room: mark })
      }
    }
  }
  return out
}

export const summary = (fs: Finding[]) => ({ fail: fs.filter((f) => f.status === 'fail').length, warn: fs.filter((f) => f.status === 'warn').length, pass: fs.filter((f) => f.status === 'pass').length })
