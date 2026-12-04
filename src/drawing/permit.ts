/**
 * The permit set's own drawings: the site (block) plan at 1:200 and the location plan, and
 * the data for the cover sheet (site data, rule checks, drawing list, signatures), as the
 * Urban Planning (Building) Regulations 2018 (GN 80) ask: a block plan to 1:200 showing the
 * building's size and position, the adjoining plots and streets (reg. 7), floor plans at
 * 1:100, and sections and elevations.
 */
import type { Project } from '../model'
import type { Pt } from '../types'
import { footprint, roofGeometry } from '../roof'
import { findRooms, planOfLevel } from '../rooms'
import { levelsByHeight, underlayOf } from '../build/levels'
import { axes, buildingLine, checkProject, houseRings, plotCorners, setbacks, siteOf, standardOf, type Site } from '../rules/rules'
import { dimension, mm, type PlanDrawing } from './plan'
import type { ViewDrawing } from './views'
import polygonClipping, { type Polygon } from 'polygon-clipping'

const ringArea = (r: Pt[]) => Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + q.x * n.y - n.x * q.y }, 0) / 2)
const close = (r: Pt[]) => [...r, r[0]]

/** the plot's description: "Plot 214, Block C, Mbweni" */
export const plotLabel = (s: Site) => [s.plotNo && `Plot No. ${s.plotNo}`, s.block && `Block ${s.block}`, s.area].filter(Boolean).join(', ')

function bounds(d: PlanDrawing, pad: number) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const g = (q: Pt) => { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
  for (const l of d.lines) { g(l.a); g(l.b) }
  for (const poly of d.walls) for (const r of poly) for (const q of r) g(q)
  for (const t of d.texts) g(t.p)
  d.extent = { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad }
}

/** the site (block) plan */
export function sitePlanDrawing(p: Project, scale: number): ViewDrawing {
  const s = siteOf(p)
  const st = standardOf(s)
  const d: ViewDrawing = { kind: 'roof', title: 'SITE PLAN', walls: [], lines: [], arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 0, y1: 0 }, extent: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  const c = plotCorners(p, s)
  const { f, r } = axes(s.front)
  // the plot boundary
  for (let i = 0; i < 4; i++) d.lines.push({ a: c[i], b: c[(i + 1) % 4], layer: 'wall', weight: 'thick' })
  // the house, filled, and the roof's edge dashed
  for (const ring of houseRings(p)) d.walls.push([close(ring)])
  const order = levelsByHeight(p).filter((i) => p.levels[i].walls.length)
  if (order.length && p.roof.style !== 'none') {
    const top = p.levels[order[order.length - 1]]
    const rects = footprint(top, findRooms(planOfLevel(top, underlayOf(p, top))), (x) => x, (y) => y)
    const g = roofGeometry(rects, p.roof.style, 0, { pitch: p.roof.pitch, overhang: p.roof.overhang })
    const polys: Polygon[] = [
      ...g.faces.filter((x) => x.kind === 'roof').map((x) => [[...x.pts.map((q) => [q[0], q[2]] as [number, number]), [x.pts[0][0], x.pts[0][2]] as [number, number]]] as Polygon),
      ...g.boxes.filter((b) => b.kind === 'slab').map((b) => [[[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1], [b.x0, b.z0]]] as Polygon),
    ].filter((poly) => ringArea(poly[0].map(([x, y]) => ({ x, y }))) > 0.01)
    if (polys.length) for (const poly of polygonClipping.union(polys[0], ...polys.slice(1))) for (const ring of poly) for (let i = 0; i + 1 < ring.length; i++) d.lines.push({ a: { x: ring[i][0], y: ring[i][1] }, b: { x: ring[i + 1][0], y: ring[i + 1][1] }, layer: 'wall', weight: 'thin', dash: true })
  }
  // building lines (the setbacks the class asks for)
  const bl = buildingLine(p, s)
  for (let i = 0; i < 4; i++) d.lines.push({ a: bl[i], b: bl[(i + 1) % 4], layer: 'dim', weight: 'fine', dash: true })
  const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const along = (q: Pt, du: number, dv: number): Pt => ({ x: q.x + r.x * du + f.x * dv, y: q.y + r.y * du + f.y * dv })
  const upright = (ang: number) => { let a = ang; if (a > Math.PI / 2 + 1e-6) a -= Math.PI; else if (a <= -Math.PI / 2 + 1e-6) a += Math.PI; return a }
  const angU = upright(Math.atan2(r.y, r.x)), angV = upright(Math.atan2(f.y, f.x))
  d.texts.push({ p: along(mid(bl[0], bl[1]), 0, mm(2.5, scale)), text: `BUILDING LINE ${st.front.toFixed(1)} m`, size: 1.8, align: 'center', layer: 'dim', rot: angU })
  // the road, in front
  const rw = s.roadWidth || 8
  const r0 = along(c[0], -3, 0), r1 = along(c[1], 3, 0)
  d.lines.push({ a: along(r0, 0, -0.5), b: along(r1, 0, -0.5), layer: 'wall', weight: 'medium' })
  d.lines.push({ a: along(r0, 0, -0.5 - rw), b: along(r1, 0, -0.5 - rw), layer: 'wall', weight: 'medium' })
  d.texts.push({ p: along(mid(c[0], c[1]), 0, -0.5 - rw / 2), text: `${(s.roadName || 'ACCESS ROAD').toUpperCase()} (${rw.toFixed(1)} m)`, size: 2.5, align: 'center', layer: 'room', bold: true, rot: angU })
  // neighbours' plot numbers outside each side
  const nb = (t: string, q: Pt, rot: number) => { if (t) d.texts.push({ p: q, text: `PLOT No. ${t}`, size: 2, align: 'center', layer: 'room', rot }) }
  nb(s.neighbours.left, along(mid(c[3], c[0]), -3, 0), angV)
  nb(s.neighbours.right, along(mid(c[1], c[2]), 3, 0), angV)
  nb(s.neighbours.rear, along(mid(c[2], c[3]), 0, 3), angU)
  // the plot's name and area, behind the house
  const area = s.width * s.depth
  d.texts.push({ p: along(mid(c[2], c[3]), 0, -mm(6, scale)), text: plotLabel(s).toUpperCase() || 'THE PLOT', size: 2.5, align: 'center', layer: 'room', bold: true, rot: angU })
  d.texts.push({ p: along(mid(c[2], c[3]), 0, -mm(10, scale)), text: `PLOT AREA ${area.toFixed(0)} m²`, size: 2, align: 'center', layer: 'room', rot: angU })
  // plot sizes and the setbacks provided
  const sb = setbacks(p, s)!
  const pts = houseRings(p).flat()
  const us = pts.map((q) => q.x * r.x + q.y * r.y), vs = pts.map((q) => q.x * f.x + q.y * f.y)
  const hu0 = Math.min(...us), hu1 = Math.max(...us), hv0 = Math.min(...vs), hv1 = Math.max(...vs)
  const P = (u: number, v: number): Pt => ({ x: r.x * u + f.x * v, y: r.y * u + f.y * v })
  const vertical = Math.abs(f.y) > 0.5
  const dim = (a: Pt, b: Pt, ea: Pt, eb: Pt, vert: boolean) => dimension(d, a, b, { a: ea, b: eb }, scale, vert, 0, -1)
  const pu0 = hu0 - sb.left, pv0 = hv0 - sb.front, pu1 = pu0 + s.width, pv1 = pv0 + s.depth
  const hm = (hu0 + hu1) / 2, vm = (hv0 + hv1) / 2
  // setbacks: a line from the house to each boundary through its middle
  dim(P(hm, pv0), P(hm, hv0), P(hm, pv0), P(hm, hv0), vertical)
  dim(P(hm, hv1), P(hm, pv1), P(hm, hv1), P(hm, pv1), vertical)
  dim(P(pu0, vm), P(hu0, vm), P(pu0, vm), P(hu0, vm), !vertical)
  dim(P(hu1, vm), P(pu1, vm), P(hu1, vm), P(pu1, vm), !vertical)
  // the plot's frontage and depth, outside it
  const g = mm(8, scale)
  dim(P(pu0, pv1 + g), P(pu1, pv1 + g), P(pu0, pv1), P(pu1, pv1), !vertical)
  dim(P(pu1 + g, pv0), P(pu1 + g, pv1), P(pu1, pv0), P(pu1, pv1), vertical)
  bounds(d, mm(6, scale))
  d.building = d.extent
  d.note = `${st.label}: setbacks ${st.front} m front, ${Math.max(st.side, 1.5)} m sides, ${st.rear} m rear; building lines dashed`
  return d
}

/** a sketch of where the plot is: the plot, its neighbours and the road, not to scale */
export function locationPlanDrawing(p: Project): ViewDrawing {
  const s = siteOf(p)
  const d: ViewDrawing = { kind: 'roof', title: 'LOCATION PLAN', walls: [], lines: [], arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 0, y1: 0 }, extent: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  // drawn at 1:500 as a diagram: plots of the site's own size, the road along the front
  const W = Math.max(10, s.width), D = Math.max(10, s.depth), rw = Math.max(6, s.roadWidth || 8)
  const box = (x0: number, y0: number, w: number, h: number, weight: 'thin' | 'thick' = 'thin') => {
    const q = [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }]
    for (let i = 0; i < 4; i++) d.lines.push({ a: q[i], b: q[(i + 1) % 4], layer: 'wall', weight })
  }
  // the site, filled; neighbours left, right and behind; one across the road
  d.walls.push([close([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: D }, { x: 0, y: D }])])
  box(0, 0, W, D, 'thick')
  for (const [x, y, t] of [[-W - 2, 0, s.neighbours.left], [W + 2, 0, s.neighbours.right], [0, -D - 2, s.neighbours.rear], [-W - 2, -D - 2, ''], [W + 2, -D - 2, ''], [0, D + rw + 2, s.neighbours.across]] as const) {
    box(x, y, W, D)
    d.texts.push({ p: { x: x + W / 2, y: y + D / 2 }, text: t ? `PLOT ${t}` : '', size: 2.2, align: 'center', layer: 'room' })
  }
  // the road
  for (const y of [D + 1, D + 1 + rw]) d.lines.push({ a: { x: -W - 6, y }, b: { x: 2 * W + 6, y }, layer: 'wall', weight: 'medium' })
  d.texts.push({ p: { x: W / 2, y: D + 1 + rw / 2 + 1 }, text: (s.roadName || 'ACCESS ROAD').toUpperCase(), size: 2.6, align: 'center', layer: 'room', bold: true })
  d.texts.push({ p: { x: W / 2, y: D / 2 - 1.5 }, text: 'SITE', size: 3.6, align: 'center', layer: 'title', bold: true })
  d.texts.push({ p: { x: W / 2, y: D / 2 + 3 }, text: s.plotNo ? `PLOT ${s.plotNo}` : '', size: 2.4, align: 'center', layer: 'title', bold: true })
  // where it is
  const where = [plotLabel(s), s.council, s.latitude && s.longitude ? `${s.latitude}, ${s.longitude}` : ''].filter(Boolean)
  where.forEach((t, i) => d.texts.push({ p: { x: -W - 6, y: -D - 8 - i * 4.2 }, text: t.toUpperCase(), size: 2.2, align: 'left', layer: 'room', bold: i === 0 }))
  bounds(d, 3)
  d.note = 'Not to scale: a sketch of where the plot is'
  return d
}

export interface PermitData {
  site: Site
  rows: [string, string][]
  checks: { status: string; title: string; cite: string }[]
}

/** the site data and rule checks for the cover sheet */
export function permitData(p: Project): PermitData {
  const s = siteOf(p)
  const st = standardOf(s)
  const order = levelsByHeight(p).filter((i) => p.levels[i].walls.length)
  const covered = houseRings(p).reduce((t, r) => t + ringArea(r), 0)
  const gfa = order.reduce((t, i) => t + houseFloor(p, i), 0)
  const area = s.width * s.depth
  const sb = setbacks(p, s)
  const rows: [string, string][] = [
    ['Plot', plotLabel(s) || '—'],
    ['Council', s.council || '—'],
    ['Title No.', s.titleNo || '—'],
    ['Owner', s.owner || '—'],
    ['Use', 'Residential: detached house'],
    ['Planning class', `${st.label} (${st.plot})`],
    ['Plot size', `${s.width.toFixed(1)} × ${s.depth.toFixed(1)} m = ${area.toFixed(0)} m²`],
    ['Ground covered', `${covered.toFixed(1)} m² (${((covered / area) * 100).toFixed(1)}%, up to ${st.coverage}%)`],
    ['Floor area, all floors', `${gfa.toFixed(1)} m² (plot ratio ${(gfa / area).toFixed(2)}, up to ${st.ratio})`],
    ['Storeys', String(order.length)],
    ['Setbacks provided', sb ? `front ${sb.front.toFixed(1)}, left ${sb.left.toFixed(1)}, right ${sb.right.toFixed(1)}, rear ${sb.rear.toFixed(1)} m` : '—'],
    ['Ground floor level', `${Math.round(s.plinth * 1000)} mm above the ground`],
  ]
  const checks = checkProject(p).filter((x) => x.status !== 'info').map((x) => ({ status: x.status, title: x.title, cite: x.cite }))
  return { site: s, rows, checks }
}

function houseFloor(p: Project, li: number) {
  const polys = houseRingsOf(p, li)
  return polys.reduce((t, r) => t + ringArea(r), 0)
}
function houseRingsOf(p: Project, li: number) {
  // one floor's outline
  const one = { ...p, levels: [p.levels[li]] } as Project
  return houseRings(one)
}
