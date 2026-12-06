/**
 * Bill of quantities from the model, priced in Tanzanian shillings.
 *
 * Quantities are measured from every floor: walls by their build-up (net of doors and
 * windows), wall faces from the solid outline (render outside, plaster inside), floors and
 * skirtings from the rooms, wet-room tiling, ceilings and slab soffits, foundations under
 * the ground floor's walls, slabs, ring beams, stairs and the roof (true sloping area,
 * ridges and hips, eaves and verges). Doors and windows are counted by type and size.
 *
 * Each item's rate is built from the price list (materials and labour, `prices.ts`) by a
 * recipe, unless the project sets its own rate for it. Totals add preliminaries,
 * contingency and, if chosen, VAT.
 */
import polygonClipping, { type Polygon } from 'polygon-clipping'
import type { Level, Project } from '../model'
import { DEFAULTS, styleOf, type Pt } from '../types'
import { len } from '../geometry'
import { findRooms, planOfLevel } from '../rooms'
import { footprint, roofGeometry } from '../roof'
import { externalWalls, footprintRings, levelAbove, levelBelow, levelsByHeight, stairShape, storeyRise, underlayOf } from '../build/levels'
import { coreOf, wallType } from '../build/walltypes'
import { wallOutlines } from '../drawing/plan'
import { STALE_DAYS, ageDays, isEstimate, pricesOf, priceByKey, uncertainty, type PriceInfo, type PriceKey } from './prices'
import type { RequestLine } from './quotes'
import { chosenFloor, facadeOf, finishFloor, floorMatOf, roofMatOf, type FloorMat } from '../palette'
import { finishOf, floorKey } from '../finish'

export interface BoqSettings {
  /** the project's own prices (TZS) */
  prices?: Partial<Record<PriceKey, number>>
  /** the project's own rates for items, by item code */
  rates?: Record<string, number>
  /** where each of the project's own prices came from (a quote, a price sheet, typed in) and when */
  priceInfo?: Partial<Record<PriceKey, PriceInfo>>
  /** the last quote request sent, so a reply can be read by its numbers */
  request?: { lines: RequestLine[]; date: string }
  /** strip foundation: width and depth below ground, m */
  footingWidth?: number
  digDepth?: number
  /** percentages on the measured work */
  prelims?: number
  contingency?: number
  vat?: boolean
}
export const BOQ_DEFAULTS = { footingWidth: 0.6, digDepth: 1.0, prelims: 5, contingency: 10, vat: false }

export type Recipe = { k: PriceKey; q: number }[]
export interface BoqItem {
  code: string
  section: string
  description: string
  unit: string
  qty: number
  recipe: Recipe
  /** TZS per unit: from the recipe, or the project's own */
  rate: number
  own: boolean
  amount: number
}
export interface BoqSection { id: string; title: string; items: BoqItem[]; total: number }
export interface Boq {
  sections: BoqSection[]
  measured: number
  prelims: number
  contingency: number
  vat: number
  total: number
  /** gross floor area (all floors, outside the walls) and the cost per m² of it */
  gfa: number
  perM2: number
  materials: { k: PriceKey; label: string; unit: string; qty: number; note: string; cost: number }[]
  labour: { fundi: number; helper: number }
  /** how sure the total is: likely low and high, from each price's source and age */
  range: { low: number; high: number }
  /** shares of the measured work priced from quotes and price sheets, typed-in prices, published figures and estimates */
  sources: { quote: number; own: number; published: number; estimate: number }
  /** prices in use older than three months */
  old: PriceKey[]
  settings: Required<Omit<BoqSettings, 'prices' | 'rates' | 'priceInfo' | 'request'>>
}

// ------------------------------------------------------------------ recipes (per unit of the item)

const concrete = (mix: 'C20' | 'C25'): Recipe => (mix === 'C20'
  ? [{ k: 'cement', q: 6.5 }, { k: 'sand', q: 0.45 }, { k: 'aggregate', q: 0.9 }, { k: 'fundi', q: 0.25 }, { k: 'helper', q: 1 }]
  : [{ k: 'cement', q: 8 }, { k: 'sand', q: 0.42 }, { k: 'aggregate', q: 0.84 }, { k: 'fundi', q: 0.3 }, { k: 'helper', q: 1.2 }])
const lay = (block: PriceKey, cement: number, sand: number): Recipe => [{ k: block, q: 10 }, { k: 'cement', q: cement }, { k: 'sand', q: sand }, { k: 'fundi', q: 0.125 }, { k: 'helper', q: 0.125 }]
const WALLING: Record<string, { desc: string; recipe: Recipe }> = {
  block100: { desc: '100 mm (4") sandcrete block walling in cement-sand mortar 1:4', recipe: lay('block100', 0.22, 0.025) },
  block125: { desc: '125 mm (5") sandcrete block walling in cement-sand mortar 1:4', recipe: lay('block125', 0.26, 0.03) },
  block150: { desc: '150 mm (6") sandcrete block walling in cement-sand mortar 1:4', recipe: lay('block150', 0.29, 0.035) },
  block200: { desc: '200 mm (8") sandcrete block walling in cement-sand mortar 1:4', recipe: lay('block200', 0.35, 0.045) },
  brick: { desc: 'One-brick (230 mm) burnt clay brick walling in cement-sand mortar 1:4', recipe: [{ k: 'brick', q: 110 }, { k: 'cement', q: 0.45 }, { k: 'sand', q: 0.06 }, { k: 'fundi', q: 0.2 }, { k: 'helper', q: 0.2 }] },
  stone: { desc: '300 mm dressed stone walling in cement-sand mortar 1:4', recipe: [{ k: 'stone', q: 0.33 }, { k: 'cement', q: 0.5 }, { k: 'sand', q: 0.07 }, { k: 'fundi', q: 0.25 }, { k: 'helper', q: 0.25 }] },
  stud: { desc: 'Gypsum board partition, 12.5 mm boards both sides on 75 mm steel studs', recipe: [{ k: 'gypsumWall', q: 1 }] },
}
const R = {
  excavate: [{ k: 'helper', q: 0.5 }] as Recipe,
  hardcore: [{ k: 'hardcore', q: 1.25 }, { k: 'helper', q: 0.4 }] as Recipe,
  dpm: [{ k: 'dpm', q: 1.1 }, { k: 'helper', q: 0.01 }] as Recipe,
  mesh: [{ k: 'mesh', q: 1.1 }, { k: 'fundi', q: 0.01 }] as Recipe,
  rebar: [{ k: 'rebar', q: 1.05 }, { k: 'fundi', q: 0.004 }, { k: 'helper', q: 0.004 }] as Recipe,
  formwork: [{ k: 'formwork', q: 1 }, { k: 'fundi', q: 0.05 }, { k: 'helper', q: 0.05 }] as Recipe,
  plaster: [{ k: 'cement', q: 0.11 }, { k: 'sand', q: 0.018 }, { k: 'fundi', q: 0.083 }, { k: 'helper', q: 0.083 }] as Recipe,
  render: [{ k: 'cement', q: 0.15 }, { k: 'sand', q: 0.024 }, { k: 'fundi', q: 0.1 }, { k: 'helper', q: 0.1 }] as Recipe,
  soffit: [{ k: 'cement', q: 0.09 }, { k: 'sand', q: 0.015 }, { k: 'fundi', q: 0.1 }, { k: 'helper', q: 0.1 }] as Recipe,
  screed: [{ k: 'cement', q: 0.25 }, { k: 'sand', q: 0.033 }, { k: 'fundi', q: 0.05 }, { k: 'helper', q: 0.05 }] as Recipe,
  floorTile: [{ k: 'floorTile', q: 1.08 }, { k: 'adhesive', q: 1 }, { k: 'fundi', q: 0.125 }, { k: 'helper', q: 0.0625 }] as Recipe,
  wallTile: [{ k: 'wallTile', q: 1.08 }, { k: 'adhesive', q: 1 }, { k: 'fundi', q: 0.15 }, { k: 'helper', q: 0.075 }] as Recipe,
  skirting: [{ k: 'skirting', q: 1.05 }, { k: 'fundi', q: 0.03 }] as Recipe,
  emulsion: [{ k: 'emulsion', q: 0.015 }, { k: 'fundi', q: 0.025 }] as Recipe,
  weathercoat: [{ k: 'weathercoat', q: 0.01 }, { k: 'fundi', q: 0.03 }] as Recipe,
  ceiling: [{ k: 'ceiling', q: 1 }] as Recipe,
  sheets: [{ k: 'sheet', q: 1.1 }, { k: 'fundi', q: 0.04 }, { k: 'helper', q: 0.04 }] as Recipe,
  trusses: [{ k: 'trusses', q: 1 }] as Recipe,
  ridge: [{ k: 'ridge', q: 1.05 }] as Recipe,
  fascia: [{ k: 'fascia', q: 1 }] as Recipe,
  gutter: [{ k: 'gutter', q: 1 }] as Recipe,
  membrane: [{ k: 'membrane', q: 1.1 }] as Recipe,
  grille: [{ k: 'grille', q: 1 }] as Recipe,
}

// ------------------------------------------------------------------ measuring

const ringArea = (r: Pt[]) => Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + q.x * n.y - n.x * q.y }, 0) / 2)
const ringLen = (r: Pt[]) => r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + Math.hypot(n.x - q.x, n.y - q.y) }, 0)
const openRing = (r: Pt[]) => (r.length > 1 && r[0].x === r[r.length - 1].x && r[0].y === r[r.length - 1].y ? r.slice(0, -1) : r)

/** the height an opening takes out of its wall: windows sill to head, doors floor to head */
function openingSize(o: { kind: 'door' | 'window'; w: number; sill?: number; head?: number }, H: number) {
  const head = Math.min(H - 0.05, o.head ?? DEFAULTS.head)
  const sill = o.kind === 'door' ? 0 : Math.max(0, Math.min(head - 0.3, o.sill ?? DEFAULTS.sill))
  return { h: head - sill, area: o.w * (head - sill) }
}

/** a room's outline length, from the cells that tile it */
function roomPerimeter(rects: { x: number; y: number; w: number; h: number }[]) {
  if (!rects.length) return 0
  const polys: Polygon[] = rects.map((q) => [[[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h], [q.x, q.y]]])
  const u = polygonClipping.union(polys[0], ...polys.slice(1))
  return u.reduce((s, poly) => s + poly.reduce((t, ring) => t + ringLen(openRing(ring.map(([x, y]) => ({ x, y })))), 0), 0)
}

export interface Measured {
  walling: Record<string, number>
  render: number
  /** of which on the ground floor (a feature finish there, or above it) */
  renderGround: number
  plaster: number
  /** floor finishes by material (none: ceramic tiles, the usual) */
  floorBy: Map<FloorMat, number>
  /** wall tiles (wet rooms to 1.8 m, kitchen splashbacks) */
  wallTiles: number
  floors: number
  screedOnly: number
  skirting: number
  ceilings: number
  soffits: number
  gfa: number
  baths: number
  kitchens: number
  /** ground floor */
  footingLength: number
  groundArea: number
  /** suspended slabs, ring beams, stairs (m³ and m²) */
  slabVolume: number
  slabArea: number
  ringBeam: number
  stairVolume: number
  roof: { slope: number; plan: number; ridges: number; eaves: number; gables: number; flatSlab: number; flatArea: number; parapet: number; style: string }
  doors: Map<string, { key: PriceKey; desc: string; n: number; area: number }>
  windows: Map<string, { key: PriceKey; desc: string; n: number; area: number }>
}

const WIN_KEY: Record<string, PriceKey> = { casement: 'winCasement', sliding: 'winSliding', fixed: 'winFixed', louvre: 'winLouvre' }
const WIN_NAME: Record<string, string> = { casement: 'casement', sliding: 'sliding', fixed: 'fixed', louvre: 'louvre' }

export function measure(p: Project): Measured {
  const m: Measured = {
    walling: {}, render: 0, renderGround: 0, floorBy: new Map(), plaster: 0, wallTiles: 0, floors: 0, screedOnly: 0, skirting: 0, ceilings: 0, soffits: 0, gfa: 0, baths: 0, kitchens: 0,
    footingLength: 0, groundArea: 0, slabVolume: 0, slabArea: 0, ringBeam: 0, stairVolume: 0,
    roof: { slope: 0, plan: 0, ridges: 0, eaves: 0, gables: 0, flatSlab: 0, flatArea: 0, parapet: 0, style: p.roof.style },
    doors: new Map(), windows: new Map(),
  }
  const order = levelsByHeight(p).filter((i) => p.levels[i].walls.length)
  if (!order.length) return m
  const ground = order[0], top = order[order.length - 1]
  for (const li of order) {
    const lv = p.levels[li]
    const H = lv.wallHeight
    const ext = new Set(externalWalls(lv.walls).map((w) => w.id))
    let extOpen = 0, intOpen = 0
    const masonry = lv.walls.filter((w) => coreOf(wallType(w, ext.has(w.id))).material !== 'stud')
    for (const w of lv.walls) {
      const L = len(w)
      if (L < 0.01) continue
      const isExt = ext.has(w.id)
      const core = coreOf(wallType(w, isExt)).material
      let open = 0
      for (const o of w.openings) {
        const s = openingSize(o, H)
        open += s.area
        // doors and windows, by type and size
        const wmm = Math.round(o.w * 100) * 10, hmm = Math.round(s.h * 100) * 10
        if (o.kind === 'door') {
          const st = styleOf(o)
          if (st === 'opening') continue
          const key: PriceKey = st === 'sliding' ? 'doorSliding' : st === 'double' ? 'doorDouble' : isExt ? 'doorExt' : 'doorInt'
          const desc = `${st === 'sliding' ? 'Aluminium sliding glazed door' : st === 'double' ? 'Double door' : isExt ? 'External door' : 'Internal door'}, ${wmm} × ${hmm} mm`
          const id = `${key}|${wmm}|${hmm}`
          const e = m.doors.get(id) ?? { key, desc, n: 0, area: 0 }
          e.n++; e.area += s.area
          m.doors.set(id, e)
        } else {
          const st = styleOf(o)
          const key = WIN_KEY[st] ?? 'winCasement'
          const id = `${key}|${wmm}|${hmm}`
          const e = m.windows.get(id) ?? { key, desc: `Aluminium ${WIN_NAME[st] ?? 'casement'} window, ${wmm} × ${hmm} mm`, n: 0, area: 0 }
          e.n++; e.area += s.area
          m.windows.set(id, e)
        }
      }
      m.walling[core] = (m.walling[core] ?? 0) + Math.max(0, L * H - open)
      if (core === 'stud') continue
      if (isExt) extOpen += open
      else intOpen += open
    }
    // wall faces: outside (render) and inside (plaster), from the outline of the masonry
    let outer = 0, inner = 0
    for (const poly of wallOutlines(masonry, { solid: true })) {
      outer += ringLen(openRing(poly[0]))
      for (const h of poly.slice(1)) inner += ringLen(openRing(h))
    }
    m.render += Math.max(0, outer * H - extOpen)
    if (li === ground) m.renderGround += Math.max(0, outer * H - extOpen)
    m.plaster += Math.max(0, inner * H - extOpen - 2 * intOpen)
    m.ringBeam += masonry.reduce((s, w) => s + len(w), 0) * 0.2 * 0.2
    const rings = footprintRings(lv.walls)
    const area = rings.reduce((s, r) => s + ringArea(r), 0)
    m.gfa += area
    if (li === ground) {
      m.footingLength = masonry.reduce((s, w) => s + len(w), 0)
      m.groundArea = area
    }
    // the slab under an upper floor, less the stair holes
    const below = levelBelow(p, li)
    if (below !== undefined) {
      const holes = (p.levels[below].stairs ?? []).reduce((s, st) => s + ringArea(stairShape(st, storeyRise(p, below)).outline), 0) + (lv.voids ?? []).reduce((s, v) => s + v.w * v.h, 0)
      const t = lv.slab ?? 0.15
      m.slabArea += Math.max(0, area - holes)
      m.slabVolume += Math.max(0, area - holes) * t
    }
    // stairs: steps and a 150 mm waist
    for (const st of lv.stairs ?? []) {
      const sh = stairShape(st, storeyRise(p, li))
      m.stairVolume += sh.steps.reduce((s, q) => s + ringArea(q.corners) * (sh.riser / 2 + 0.15), 0)
    }
    // rooms: floors, skirtings, wet-room tiles, ceilings
    const rooms = findRooms(planOfLevel(lv, underlayOf(p, lv)))
    const doorWidths = lv.walls.reduce((s, w) => s + w.openings.filter((o) => o.kind === 'door').reduce((t, o) => t + o.w * (ext.has(w.id) ? 1 : 2), 0), 0)
    let per = 0
    const fin = finishOf(p.finish)
    for (const r of rooms) {
      const rp = roomPerimeter(r.rects)
      per += rp
      // a double-height void has no floor
      const voidArea = (lv.voids ?? []).reduce((s, v) => s + r.rects.reduce((t, q) => t + Math.max(0, Math.min(q.x + q.w, v.x + v.w) - Math.max(q.x, v.x)) * Math.max(0, Math.min(q.y + q.h, v.y + v.h) - Math.max(q.y, v.y)), 0), 0)
      const area = Math.max(0, r.area - voidArea)
      const label = lv.labels.find((l) => l.id === r.labelId)
      const fm = chosenFloor(p.palette, label, r.type, r.name) ?? finishFloor(label?.finish ?? p.finish, finishOf(label?.finish ?? fin.id).floors[floorKey(r.type, r.name)])
      if ((r.type === 'garage' || r.type === 'store') && !fm) m.screedOnly += area
      else {
        m.floors += area
        if (fm && fm !== 'ceramic') m.floorBy.set(fm, (m.floorBy.get(fm) ?? 0) + area)
      }
      if (r.type === 'bath') { m.wallTiles += rp * 1.8; m.baths++ }
      if (r.type === 'kitchen') { m.wallTiles += (rp / 2) * 0.6; m.kitchens++ }
      // overhead: a ceiling under the roof, or the slab of the floor above
      if (li === top && p.roof.style !== 'flat' && p.roof.style !== 'none') m.ceilings += r.area
      else if (levelAbove(p, li) !== undefined || p.roof.style === 'flat') m.soffits += r.area
    }
    m.skirting += Math.max(0, per - doorWidths)
  }
  // roof, on the top floor
  const t = p.levels[top]
  if (p.roof.style !== 'none') {
    const rects = footprint(t, findRooms(planOfLevel(t, underlayOf(p, t))), (x) => x, (y) => y)
    const g = roofGeometry(rects, p.roof.style, t.elevation + t.wallHeight, { pitch: p.roof.pitch, overhang: p.roof.overhang })
    const area3 = (pts: [number, number, number][]) => {
      let nx = 0, ny = 0, nz = 0
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length]
        nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1])
      }
      return Math.hypot(nx, ny, nz) / 2
    }
    const minH = Math.min(...g.faces.flatMap((f) => f.pts.map((q) => q[1])), Infinity)
    for (const f of g.faces) {
      if (f.kind === 'gable') { m.roof.gables += area3(f.pts); continue }
      m.roof.slope += area3(f.pts)
      m.roof.plan += ringArea(f.pts.map((q) => ({ x: q[0], y: q[2] })))
      for (let i = 0; i < f.pts.length; i++) {
        const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
        const atEave = Math.abs(a[1] - minH) < 0.01 && Math.abs(b[1] - minH) < 0.01
        if (atEave) m.roof.eaves += L
        else if (Math.abs(a[1] - b[1]) < 1e-6) m.roof.ridges += L / 2 // a ridge is shared by two slopes
        else {
          // a hip (shared, counted from both sides) or a verge at a gable (one side only)
          const shared = g.faces.some((o) => o !== f && o.kind === 'roof' && o.pts.some((q) => Math.hypot(q[0] - a[0], q[1] - a[1], q[2] - a[2]) < 1e-6) && o.pts.some((q) => Math.hypot(q[0] - b[0], q[1] - b[1], q[2] - b[2]) < 1e-6))
          if (shared) m.roof.ridges += L / 2
          else m.roof.eaves += L
        }
      }
    }
    for (const b of g.boxes) {
      const v = (b.x1 - b.x0) * (b.y1 - b.y0) * (b.z1 - b.z0)
      if (b.kind === 'slab') { m.roof.flatSlab += v; m.roof.flatArea += (b.x1 - b.x0) * (b.z1 - b.z0) }
      else m.roof.parapet += Math.max(b.x1 - b.x0, b.z1 - b.z0) * (b.y1 - b.y0)
    }
    if (p.roof.style === 'flat') m.roof.plan = m.roof.flatArea
  }
  return m
}

// ------------------------------------------------------------------ pricing

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d

export function buildBoq(p: Project, s: BoqSettings = {}): Boq {
  const settings = { ...BOQ_DEFAULTS, ...Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== undefined && !['prices', 'rates', 'priceInfo', 'request'].includes(k))) } as Boq['settings']
  const price = pricesOf(s.prices)
  const m = measure(p)
  const sections: BoqSection[] = []
  let cur: BoqSection | null = null
  const section = (id: string, title: string) => { cur = { id, title, items: [], total: 0 }; sections.push(cur) }
  const item = (code: string, description: string, unit: string, qty: number, recipe: Recipe) => {
    const q = round(qty, unit === 'nr' || unit === 'set' ? 0 : 2)
    if (!(q > 0)) return
    const own = s.rates?.[code]
    const rate = own ?? Math.round(recipe.reduce((t, r) => t + r.q * price[r.k], 0))
    const it: BoqItem = { code, section: cur!.id, description, unit, qty: q, recipe, rate, own: own !== undefined, amount: Math.round(q * rate) }
    cur!.items.push(it)
    cur!.total += it.amount
  }
  const fw = settings.footingWidth, dig = settings.digDepth

  section('A', 'Substructure')
  item('A1', `Excavate trenches for strip foundations, ${Math.round(fw * 1000)} mm wide, ${Math.round(dig * 1000)} mm deep, and cart away`, 'm³', m.footingLength * fw * dig, R.excavate)
  item('A2', 'Plain concrete C20 (1:2:4) in strip footings, 200 mm thick', 'm³', m.footingLength * fw * 0.2, concrete('C20'))
  item('A3', '200 mm (8") sandcrete block foundation walling, cores filled, from footing to floor level', 'm²', m.footingLength * Math.max(0.3, dig - 0.2 + 0.15), [...WALLING.block200.recipe, { k: 'cement', q: 0.3 }, { k: 'sand', q: 0.02 }, { k: 'aggregate', q: 0.04 }])
  item('A4', 'Hardcore filling under the ground floor slab, 200 mm, compacted in layers', 'm³', m.groundArea * 0.2, R.hardcore)
  item('A5', 'Polythene damp-proof membrane under the slab, laps sealed', 'm²', m.groundArea, R.dpm)
  item('A6', 'Concrete C20 (1:2:4) ground floor slab, 100 mm', 'm³', m.groundArea * 0.1, concrete('C20'))
  item('A7', 'BRC mesh A142 in the ground floor slab', 'm²', m.groundArea, R.mesh)

  section('B', 'Concrete: upper floors, ring beams and stairs')
  item('B1', 'Reinforced concrete C25 (1:1.5:3) in suspended floor slabs', 'm³', m.slabVolume, concrete('C25'))
  item('B2', 'Formwork to soffits of suspended slabs', 'm²', m.slabArea, R.formwork)
  item('B3', 'Reinforced concrete C20 ring beams 200 × 200 mm on all masonry walls', 'm³', m.ringBeam, concrete('C20'))
  item('B4', 'Formwork to the sides of ring beams', 'm²', m.ringBeam * 10, R.formwork)
  item('B5', 'Reinforced concrete C25 in stairs and landings', 'm³', m.stairVolume, concrete('C25'))
  item('B6', 'High-yield bar reinforcement, cut, bent and fixed (slabs 90, beams 110, stairs 100 kg/m³)', 'kg', m.slabVolume * 90 + m.ringBeam * 110 + m.stairVolume * 100, R.rebar)

  section('C', 'Walling')
  const wallOrder = ['block200', 'block150', 'block125', 'block100', 'brick', 'stone', 'stud']
  wallOrder.forEach((k, i) => { if (m.walling[k]) item(`C${i + 1}`, `${WALLING[k].desc}, net of openings`, 'm²', m.walling[k], WALLING[k].recipe) })
  if (m.roof.gables) item('C8', '150 mm (6") sandcrete block walling to gables', 'm²', m.roof.gables, WALLING.block150.recipe)
  if (m.roof.parapet) item('C9', '150 mm (6") sandcrete block parapet walling', 'm²', m.roof.parapet, WALLING.block150.recipe)

  section('D', 'Roofing')
  if (p.roof.style === 'flat') {
    item('D1', 'Reinforced concrete C25 flat roof slab, 220 mm', 'm³', m.roof.flatSlab, concrete('C25'))
    item('D2', 'Formwork to the roof slab soffit', 'm²', m.roof.flatArea, R.formwork)
    item('D3', 'Reinforcement to the roof slab (100 kg/m³)', 'kg', m.roof.flatSlab * 100, R.rebar)
    item('D4', 'Torch-on waterproofing membrane with upstands at parapets', 'm²', m.roof.flatArea, R.membrane)
  } else if (p.roof.style !== 'none') {
    item('D1', 'Treated timber trusses, wall plates and purlins (measured on plan)', 'm²', m.roof.plan, R.trusses)
    const rm = p.palette && p.palette.roofMat !== 'mabati' ? roofMatOf(p.palette.roofMat) : null
    if (rm) item('D2', `${rm.desc} (sloping area at ${p.roof.pitch ?? (p.roof.style === 'shed' ? 8 : 25)}°, laps allowed)`, 'm²', m.roof.slope, [{ k: rm.price, q: 1 }])
    else item('D2', `Pre-painted gauge 28 roofing sheets on purlins (sloping area at ${p.roof.pitch ?? (p.roof.style === 'shed' ? 8 : 25)}°, laps allowed)`, 'm²', m.roof.slope, R.sheets)
    item('D3', 'Ridge and hip capping', 'm', m.roof.ridges, R.ridge)
    item('D4', 'Fascia and barge boards, 225 × 25 mm, painted', 'm', m.roof.eaves, R.fascia)
    item('D5', 'PVC gutters with downpipes to the eaves', 'm', m.roof.eaves, R.gutter)
  }

  section('E', 'Doors and windows')
  let n = 1
  for (const d of [...m.doors.values()].sort((a, b) => a.desc.localeCompare(b.desc))) {
    if (d.key === 'doorSliding') item(`E${n++}`, `${d.desc} (${d.n} nr)`, 'm²', d.area, [{ k: d.key, q: 1 }])
    else item(`E${n++}`, `${d.desc}, with frame, hinges and lock`, 'nr', d.n, [{ k: d.key, q: 1 }])
  }
  let winArea = 0
  for (const w of [...m.windows.values()].sort((a, b) => a.desc.localeCompare(b.desc))) {
    item(`E${n++}`, `${w.desc} (${w.n} nr)`, 'm²', w.area, [{ k: w.key, q: 1 }])
    winArea += w.area
  }
  item(`E${n++}`, 'Burglar-proof steel grilles to windows', 'm²', winArea, R.grille)

  section('F', 'Finishes')
  item('F1', 'Internal plaster 15 mm, cement-sand 1:4, to walls', 'm²', m.plaster, R.plaster)
  item('F2', 'External render 20 mm, cement-sand 1:4, to walls and gables', 'm²', m.render + m.roof.gables, R.render)
  item('F3', 'Plaster 12 mm to concrete soffits', 'm²', m.soffits, R.soffit)
  item('F4', 'Gypsum board ceilings on brandering under the roof', 'm²', m.ceilings, R.ceiling)
  item('F5', 'Cement-sand screed 30 mm to floors', 'm²', m.floors + m.screedOnly, R.screed)
  const special = [...m.floorBy.values()].reduce((a, b) => a + b, 0)
  item('F6', 'Ceramic floor tiles on adhesive, grouted', 'm²', Math.max(0, m.floors - special), R.floorTile)
  item('F7', 'Tile skirting 100 mm', 'm', m.skirting, R.skirting)
  item('F8', 'Ceramic wall tiles: bathrooms to 1.8 m, kitchen splashbacks 600 mm', 'm²', m.wallTiles, R.wallTile)
  item('F9', 'Emulsion paint, three coats, to plastered walls, soffits and ceilings', 'm²', Math.max(0, m.plaster - m.wallTiles) + m.soffits + m.ceilings, R.emulsion)
  // the outside finish: paint, or the material chosen (with a feature finish on the ground or upper floors)
  const pal = p.palette
  const outside = m.render + m.roof.gables
  const accentArea = pal && pal.accent !== 'none' ? (pal.accentOn === 'ground' ? m.renderGround : m.render - m.renderGround) : 0
  const faces: [string, number][] = pal ? [[pal.facade, outside - accentArea], ...(accentArea > 0 ? [[pal.accent, accentArea] as [string, number]] : [])] : [['paint', outside]]
  const byFacade = new Map<string, number>()
  for (const [f, a] of faces) byFacade.set(f, (byFacade.get(f) ?? 0) + a)
  let fn = 10
  for (const [f, a] of byFacade) {
    const d = facadeOf(f as Parameters<typeof facadeOf>[0])
    if (f === 'paint') item(`F${fn++}`, 'Exterior weathercoat paint, two coats, to rendered walls', 'm²', a, R.weathercoat)
    else item(`F${fn++}`, d.desc, 'm²', a, [{ k: d.price, q: 1 }])
  }
  // floor finishes other than ceramic tiles
  for (const [fm, a] of [...m.floorBy].sort((x, y) => y[1] - x[1])) {
    const d = floorMatOf(fm)
    if (d?.price) item(`F${fn++}`, d.desc, 'm²', a, [{ k: d.price, q: 1 }])
  }

  section('G', 'Services (allowances)')
  item('G1', 'Electrical installation complete, measured on the gross floor area', 'm²', m.gfa, [{ k: 'electrical', q: 1 }])
  item('G2', 'Plumbing and drainage pipework, measured on the gross floor area', 'm²', m.gfa, [{ k: 'plumbing', q: 1 }])
  item('G3', 'Bathroom fittings (WC, basin, shower, taps), one set per bathroom', 'set', m.baths, [{ k: 'sanitary', q: 1 }])
  item('G4', 'Kitchen sink with taps, one per kitchen', 'nr', m.kitchens, [{ k: 'sink', q: 1 }])

  const measured = sections.reduce((t, x) => t + x.total, 0)

  // how sure: each price's share of the work, its source and its age
  let lo = 0, hi = 0
  const src = { quote: 0, own: 0, published: 0, estimate: 0 }
  const used = new Set<PriceKey>()
  for (const sec of sections) for (const it of sec.items) {
    if (it.own) { lo += it.amount * 0.9; hi += it.amount * 1.1; src.own += it.amount; continue }
    for (const r of it.recipe) {
      const part = r.q * price[r.k] * it.qty
      const info = s.priceInfo?.[r.k]
      const own = s.prices?.[r.k] !== undefined
      const u = uncertainty(r.k, info, own)
      lo += part * (1 - u); hi += part * (1 + u)
      used.add(r.k)
      if (info && info.kind !== 'own') src.quote += part
      else if (own) src.own += part
      else if (isEstimate(r.k)) src.estimate += part
      else src.published += part
    }
  }
  const share = (v: number) => (measured > 0 ? Math.round((v / measured) * 100) / 100 : 0)
  const sources = { quote: share(src.quote), own: share(src.own), published: share(src.published), estimate: share(src.estimate) }
  const old = [...used].filter((k) => s.priceInfo?.[k] && ageDays(s.priceInfo[k]!.date) > STALE_DAYS)
  const onTop = (v: number) => { const pr = v * (1 + settings.prelims / 100); const ct = pr * (1 + settings.contingency / 100); return Math.round(ct * (settings.vat ? 1.18 : 1)) }

  const prelims = Math.round((measured * settings.prelims) / 100)
  const contingency = Math.round(((measured + prelims) * settings.contingency) / 100)
  const vat = settings.vat ? Math.round((measured + prelims + contingency) * 0.18) : 0
  const total = measured + prelims + contingency + vat

  // materials and labour, from the recipes of items priced from them
  const mats = new Map<PriceKey, number>()
  for (const sec of sections) for (const it of sec.items) if (!it.own) for (const r of it.recipe) mats.set(r.k, (mats.get(r.k) ?? 0) + r.q * it.qty)
  const notes: Partial<Record<PriceKey, (q: number) => string>> = {
    cement: (q) => `${Math.ceil(q / 20)} tonnes`,
    sand: (q) => `about ${Math.ceil(q / 5)} tipper loads of 5 m³`,
    aggregate: (q) => `about ${Math.ceil(q / 5)} tipper loads of 5 m³`,
    rebar: (q) => `about ${Math.ceil(q / 10.66)} Y12 bars of 12 m`,
    sheet: (q) => `about ${Math.ceil(q / 3.05)} sheets of 3 m × 1 m cover`,
    floorTile: (q) => `about ${Math.ceil(q / 1.44)} boxes of 1.44 m²`,
    wallTile: (q) => `about ${Math.ceil(q / 1.5)} boxes of 1.5 m²`,
  }
  const materials = [...mats.entries()].filter(([k]) => k !== 'fundi' && k !== 'helper').map(([k, q]) => {
    const pr = priceByKey(k)
    const qty = ['nr', 'bag', 'bucket', 'set'].includes(pr.unit) ? Math.ceil(q) : round(q, 1)
    return { k, label: pr.label, unit: pr.unit, qty, note: notes[k]?.(q) ?? '', cost: Math.round(qty * price[k]) }
  }).sort((a, b) => b.cost - a.cost)

  return {
    sections: sections.filter((x) => x.items.length), measured, prelims, contingency, vat, total,
    gfa: round(m.gfa, 1), perM2: m.gfa > 0 ? Math.round(total / m.gfa) : 0,
    materials, labour: { fundi: Math.ceil(mats.get('fundi') ?? 0), helper: Math.ceil(mats.get('helper') ?? 0) }, settings,
    range: { low: onTop(lo), high: onTop(hi) }, sources, old,
  }
}

/** shillings with thousands separators */
export const tzs = (v: number) => Math.round(v).toLocaleString('en-US')

export function boqCsv(p: Project, b: Boq): string {
  const q = (v: string | number) => (typeof v === 'number' ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const rows: (string | number)[][] = [[`Bill of quantities: ${p.name}`], ['Prices in Tanzanian shillings (TZS)'], [], ['Item', 'Description', 'Unit', 'Quantity', 'Rate (TZS)', 'Amount (TZS)']]
  for (const s of b.sections) {
    rows.push([s.id, s.title.toUpperCase()])
    for (const it of s.items) rows.push([it.code, it.description, it.unit, it.qty, it.rate, it.amount])
    rows.push(['', `Total ${s.title}`, '', '', '', s.total], [])
  }
  rows.push(['', 'Measured work', '', '', '', b.measured])
  rows.push(['', `Preliminaries ${b.settings.prelims}%`, '', '', '', b.prelims])
  rows.push(['', `Contingency ${b.settings.contingency}%`, '', '', '', b.contingency])
  if (b.settings.vat) rows.push(['', 'VAT 18%', '', '', '', b.vat])
  rows.push(['', 'TOTAL', '', '', '', b.total])
  rows.push(['', 'Likely range', '', '', b.range.low, b.range.high])
  rows.push(['', `Priced from quotes ${Math.round(b.sources.quote * 100)}%, typed in ${Math.round(b.sources.own * 100)}%, published figures ${Math.round(b.sources.published * 100)}%, estimates ${Math.round(b.sources.estimate * 100)}%`], [])
  rows.push(['', `Gross floor area ${b.gfa} m²; cost per m² TZS ${tzs(b.perM2)}`], [])
  rows.push(['MATERIALS'], ['', 'Material', 'Unit', 'Quantity', 'Cost (TZS)', 'Note'])
  for (const mt of b.materials) rows.push(['', mt.label, mt.unit, mt.qty, mt.cost, mt.note])
  rows.push(['', 'Skilled labour (fundi)', 'days', b.labour.fundi], ['', 'Labourers', 'days', b.labour.helper])
  return '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n'
}

/** levels used in a bill: for the panel's heading */
export const floorsIn = (p: Project) => levelsByHeight(p).filter((i) => p.levels[i].walls.length).map((i): Level => p.levels[i])
