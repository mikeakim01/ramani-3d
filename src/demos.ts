/**
 * Demo buildings: five multi-storey projects drawn in code, ready to open straight into 3D.
 *
 * Each floor is described as rooms (rectangles, metres, x to the right and y down the page) and
 * the doors between them. Walls are worked out from the rooms' edges: outside edges become 23 cm
 * external walls, shared edges 15 cm partitions, and edges between rooms that are open to each
 * other get no wall. Windows are placed on the outside walls by kind of room.
 */
import type { Stair } from './build/levels'
import type { FinishId } from './finish'
import { emptyLevel, type Level, type Project, type Railing, type Void } from './model'
import type { RoofStyle } from './roof'
import { uid, type DoorStyle, type Opening, type RoomLabel, type RoomType, type Wall, type WindowStyle } from './types'

const EXT = 0.23, INT = 0.15

interface RoomSpec {
  name: string
  type: RoomType
  x0: number; y0: number; x1: number; y1: number
  /** an opening in the floor over a double-height room below (no label, railed where open) */
  void?: boolean
  /** outside walls of this room are parapets this high, m (a roof terrace) */
  parapet?: number
  noLabel?: boolean
  finish?: FinishId
  /** the name shown, when two rooms on a floor share one (the two flats) */
  label?: string
}
interface DoorSpec {
  a: string
  /** the other room, or 'out' with the side of room a */
  b: string
  side?: 'N' | 'S' | 'E' | 'W'
  w?: number
  style?: DoorStyle
  /** where along the shared edge, 0–1 (default the middle) */
  at?: number
  main?: boolean
}
interface FloorDef {
  name: string
  elevation: number
  wallHeight: number
  rooms: RoomSpec[]
  /** pairs of rooms open to each other: no wall between them */
  open?: [string, string][]
  doors: DoorSpec[]
  stairs?: Omit<Stair, 'id'>[]
  rail?: Railing
}
interface BuildingDef {
  id: string
  name: string
  kind: string
  blurb: string
  finish: FinishId
  roof: RoofStyle
  floors: FloorDef[]
}

const N = -Math.PI / 2, S = Math.PI / 2
const R = (name: string, type: RoomType, x0: number, y0: number, x1: number, y1: number, o: Partial<RoomSpec> = {}): RoomSpec => ({ name, type, x0, y0, x1, y1, ...o })

// ------------------------------------------------------------------ walls from rooms

const K = (v: number) => Math.round(v * 1000) / 1000
interface Seg { a: number; b: number; ext: boolean; h?: number }

function floorWalls(f: FloorDef): { walls: Wall[]; ok: (a: RoomSpec, b: RoomSpec | null, horiz: boolean, line: number, s0: number, s1: number) => Wall | null } {
  const open = new Set((f.open ?? []).flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]))
  const walls: Wall[] = []
  for (const horiz of [true, false]) {
    // every line an edge lies on
    const lines = new Set<number>()
    for (const r of f.rooms) for (const v of horiz ? [r.y0, r.y1] : [r.x0, r.x1]) lines.add(K(v))
    for (const line of [...lines].sort((a, b) => a - b)) {
      // rooms on each side of this line, and the breakpoints along it
      const before = f.rooms.filter((r) => K(horiz ? r.y1 : r.x1) === line)
      const after = f.rooms.filter((r) => K(horiz ? r.y0 : r.x0) === line)
      const span = (r: RoomSpec) => (horiz ? [r.x0, r.x1] : [r.y0, r.y1])
      const pts = [...new Set([...before, ...after].flatMap((r) => span(r).map(K)))].sort((a, b) => a - b)
      const segs: Seg[] = []
      for (let i = 0; i + 1 < pts.length; i++) {
        const m = (pts[i] + pts[i + 1]) / 2
        const on = (r: RoomSpec) => { const [a, b] = span(r); return a < m && m < b }
        const A = before.find(on), B = after.find(on)
        if (!A && !B) continue
        if (A && B && open.has(`${A.name}|${B.name}`)) continue
        const ext = !A || !B
        const room = A ?? B!
        const h = ext && room.parapet ? room.parapet : undefined
        const last = segs[segs.length - 1]
        if (last && K(last.b) === pts[i] && last.ext === ext && last.h === h) last.b = pts[i + 1]
        else segs.push({ a: pts[i], b: pts[i + 1], ext, h })
      }
      for (const g of segs) {
        const w: Wall = {
          id: uid('w'),
          a: horiz ? { x: g.a, y: line } : { x: line, y: g.a },
          b: horiz ? { x: g.b, y: line } : { x: line, y: g.b },
          t: g.ext ? EXT : INT,
          openings: [],
        }
        if (g.h) w.h = g.h
        walls.push(w)
      }
    }
  }
  // the wall along a line that holds the stretch s0–s1
  const ok = (_a: RoomSpec, _b: RoomSpec | null, horiz: boolean, line: number, s0: number, s1: number) =>
    walls.find((w) => (horiz ? K(w.a.y) === K(line) && K(w.b.y) === K(line) && w.a.x <= s0 + 1e-6 && w.b.x >= s1 - 1e-6
      : K(w.a.x) === K(line) && K(w.b.x) === K(line) && w.a.y <= s0 + 1e-6 && w.b.y >= s1 - 1e-6)) ?? null
  return { walls, ok }
}

/** the edge rooms a and b share (or a's side facing out): line, which way, and the shared stretch */
function sharedEdge(a: RoomSpec, b: RoomSpec | null, side?: DoorSpec['side']) {
  if (!b) {
    if (side === 'N') return { horiz: true, line: a.y0, s0: a.x0, s1: a.x1 }
    if (side === 'S') return { horiz: true, line: a.y1, s0: a.x0, s1: a.x1 }
    if (side === 'W') return { horiz: false, line: a.x0, s0: a.y0, s1: a.y1 }
    return { horiz: false, line: a.x1, s0: a.y0, s1: a.y1 }
  }
  if (K(a.y1) === K(b.y0) || K(a.y0) === K(b.y1)) {
    const s0 = Math.max(a.x0, b.x0), s1 = Math.min(a.x1, b.x1)
    if (s1 > s0) return { horiz: true, line: K(a.y1) === K(b.y0) ? a.y1 : a.y0, s0, s1 }
  }
  if (K(a.x1) === K(b.x0) || K(a.x0) === K(b.x1)) {
    const s0 = Math.max(a.y0, b.y0), s1 = Math.min(a.y1, b.y1)
    if (s1 > s0) return { horiz: false, line: K(a.x1) === K(b.x0) ? a.x1 : a.x0, s0, s1 }
  }
  return null
}

/** put an opening centred at `c` (along the wall's axis) into the wall */
function place(w: Wall, horiz: boolean, c: number, o: Omit<Opening, 'id' | 'at'>): Opening {
  const at = horiz ? c - w.a.x : c - w.a.y
  const op: Opening = { id: uid('o'), at, ...o }
  w.openings.push(op)
  return op
}

const WIN: Partial<Record<RoomType, { w: number; sill: number; head: number; every: number; max: number; style: WindowStyle }>> = {
  living: { w: 2.4, sill: 0.45, head: 2.4, every: 3.2, max: 4, style: 'sliding' },
  dining: { w: 2.0, sill: 0.45, head: 2.4, every: 3.2, max: 2, style: 'sliding' },
  bedroom: { w: 1.5, sill: 0.9, head: 2.2, every: 4.5, max: 2, style: 'casement' },
  office: { w: 1.5, sill: 0.9, head: 2.2, every: 4.5, max: 1, style: 'casement' },
  kitchen: { w: 1.5, sill: 1.05, head: 2.2, every: 4, max: 1, style: 'casement' },
  bath: { w: 0.9, sill: 1.5, head: 2.1, every: 9, max: 1, style: 'louvre' },
  corridor: { w: 1.2, sill: 0.9, head: 2.2, every: 9, max: 1, style: 'casement' },
}

function makeLevel(f: FloorDef): { lv: Level; entrance: { wallId: string; openingId: string } | null } {
  const lv = { ...emptyLevel(f.name), elevation: f.elevation, wallHeight: f.wallHeight }
  const { walls, ok } = floorWalls(f)
  const byName = (n: string) => {
    const r = f.rooms.find((x) => x.name === n)
    if (!r) throw new Error(`demo: no room ${n} on ${f.name}`)
    return r
  }
  let entrance: { wallId: string; openingId: string } | null = null
  const busy = new Map<Wall, [number, number][]>()
  const mark = (w: Wall, c: number, half: number) => { const l = busy.get(w) ?? []; l.push([c - half, c + half]); busy.set(w, l) }
  // doors
  for (const d of f.doors) {
    const a = byName(d.a), b = d.b === 'out' ? null : byName(d.b)
    const e = sharedEdge(a, b, d.side)
    if (!e) throw new Error(`demo: ${d.a} and ${d.b} don't touch on ${f.name}`)
    const width = d.w ?? 0.9
    const w = ok(a, b, e.horiz, e.line, e.s0, e.s1) ?? ok(a, b, e.horiz, e.line, e.s0 + width, e.s1 - width)
    if (!w) throw new Error(`demo: no wall between ${d.a} and ${d.b} on ${f.name}`)
    const lo = Math.max(e.s0, e.horiz ? w.a.x : w.a.y) + width / 2 + 0.15
    const hi = Math.min(e.s1, e.horiz ? w.b.x : w.b.y) - width / 2 - 0.15
    const c = Math.min(hi, Math.max(lo, e.s0 + (e.s1 - e.s0) * (d.at ?? 0.5)))
    const op = place(w, e.horiz, c, { kind: 'door', w: width, style: d.style ?? (width > 1.25 ? 'double' : 'single'), head: d.style === 'sliding' && width > 2 ? Math.min(2.4, f.wallHeight - 0.3) : undefined })
    mark(w, c, width / 2 + 0.35)
    if (d.main) entrance = { wallId: w.id, openingId: op.id }
  }
  // windows on the outside walls, by kind of room (tall fixed glass for a double-height void)
  for (const r of f.rooms) {
    if (r.parapet) continue
    const spec = r.void ? { w: 2.4, sill: 0.3, head: Math.min(2.6, f.wallHeight - 0.25), every: 3, max: 4, style: 'fixed' as WindowStyle } : WIN[r.type]
    if (!spec) continue
    for (const side of ['N', 'S', 'E', 'W'] as const) {
      const e = sharedEdge(r, null, side)!
      for (const w of walls) {
        if (w.t !== EXT || w.h) continue
        const horiz = K(w.a.y) === K(w.b.y)
        if (horiz !== e.horiz || K(horiz ? w.a.y : w.a.x) !== K(e.line)) continue
        const s0 = Math.max(e.s0, horiz ? w.a.x : w.a.y) + 0.45, s1 = Math.min(e.s1, horiz ? w.b.x : w.b.y) - 0.45
        const L = s1 - s0
        if (L < spec.w) continue
        const n = Math.max(1, Math.min(spec.max, Math.floor((L + 0.6) / spec.every) || 1))
        for (let i = 0; i < n; i++) {
          const c = s0 + (L / n) * (i + 0.5)
          if ((busy.get(w) ?? []).some(([p, q]) => c + spec.w / 2 > p && c - spec.w / 2 < q)) continue
          place(w, horiz, c, { kind: 'window', w: spec.w, style: spec.style, sill: spec.sill, head: Math.min(spec.head, f.wallHeight - 0.25) })
          mark(w, c, spec.w / 2 + 0.2)
        }
      }
    }
  }
  lv.walls = walls
  lv.labels = f.rooms.filter((r) => !r.void && !r.noLabel).map((r): RoomLabel => ({ id: uid('l'), p: { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }, name: r.label ?? r.name, type: r.type, ...(r.finish ? { finish: r.finish } : {}) }))
  const voids: Void[] = f.rooms.filter((r) => r.void).map((r) => ({ id: uid('v'), x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0, rail: f.rail ?? 'steel' }))
  if (voids.length) lv.voids = voids
  if (f.stairs?.length) lv.stairs = f.stairs.map((s) => ({ id: uid('st'), ...s }))
  return { lv, entrance }
}

/** a demo as a project, ready for the 3D view */
export function demoProject(d: BuildingDef): Project {
  const made = d.floors.map(makeLevel)
  return {
    version: 3,
    name: d.name,
    units: 'metric',
    underlay: { image: null, w: 0, h: 0, mPerPx: 0.02, note: 'Demo building, drawn in metres' },
    levels: made.map((m) => m.lv),
    active: 0,
    roof: { style: d.roof },
    entrance: made[0].entrance,
    finish: d.finish === 'classic' ? undefined : d.finish,
  }
}

// ------------------------------------------------------------------ the five buildings

const mirrorX = (r: RoomSpec, W: number, tag: string): RoomSpec => ({ ...r, name: `${r.name}${tag}`, label: r.name, x0: W - r.x1, x1: W - r.x0 })

/** one floor of the apartment block: two flats either side of a stair core */
function flatsFloor(i: number): FloorDef {
  const W = 20
  const left: RoomSpec[] = [
    R('Bedroom 1', 'bedroom', 0, 0, 4, 4.2), R('Bath', 'bath', 4, 0, 5.8, 4.2), R('Bedroom 2', 'bedroom', 5.8, 0, 8.5, 4.2),
    R('Hall', 'corridor', 0, 4.2, 8.5, 5.8), R('Kitchen', 'kitchen', 0, 5.8, 3.5, 12), R('Living', 'living', 3.5, 5.8, 8.5, 12),
  ]
  const tag = ' (B)'
  const right = left.map((r) => mirrorX(r, W, tag))
  const flatDoors = (t: string): DoorSpec[] => [
    { a: `Bedroom 1${t}`, b: `Hall${t}`, at: 0.7 }, { a: `Bath${t}`, b: `Hall${t}`, w: 0.8 }, { a: `Bedroom 2${t}`, b: `Hall${t}`, at: 0.4 },
    { a: `Hall${t}`, b: `Living${t}`, w: 2.0, style: 'opening', at: 0.6 }, { a: `Hall${t}`, b: 'Stair and lobby' },
  ]
  return {
    name: i === 0 ? 'Ground floor' : `${['', 'First', 'Second', 'Third'][i]} floor`,
    elevation: i * 3,
    wallHeight: 2.85,
    rooms: [...left, ...right, R('Stair and lobby', 'corridor', 8.5, 0, 11.5, 12)],
    open: [['Kitchen', 'Living'], [`Kitchen${tag}`, `Living${tag}`]],
    doors: [...flatDoors(''), ...flatDoors(tag), ...(i === 0 ? [{ a: 'Stair and lobby', b: 'out', side: 'S' as const, w: 1.6, style: 'double' as const, main: true }] : [])],
    stairs: i < 3 ? [{ x: 9.25, y: 3.8, dir: N, width: 1.25, kind: 'u' as const, turn: 1 as const, rail: 'steel' as const }] : [],
  }
}

export const DEMOS: BuildingDef[] = [
  {
    id: 'villa', name: 'Two-storey villa', kind: 'Villa', finish: 'gallery', roof: 'hip',
    blurb: 'Open-plan living with a kitchen island, guest suite and study downstairs; master suite and two bedrooms up an open timber stair.',
    floors: [
      {
        name: 'Ground floor', elevation: 0, wallHeight: 2.85,
        rooms: [
          R('Kitchen', 'kitchen', 0, 0, 4.5, 5), R('Dining', 'dining', 4.5, 0, 9, 5), R('Living room', 'living', 0, 5, 9, 11),
          R('Study', 'office', 9, 0, 15, 3), R('Hall', 'corridor', 9, 3, 11.5, 11),
          R('Guest bedroom', 'bedroom', 11.5, 3, 15, 8), R('Guest bath', 'bath', 11.5, 8, 15, 11),
        ],
        open: [['Kitchen', 'Dining'], ['Dining', 'Living room']],
        doors: [
          { a: 'Hall', b: 'out', side: 'S', w: 1.0, at: 0.3, main: true },
          { a: 'Hall', b: 'Dining', w: 1.4, style: 'opening' },
          { a: 'Hall', b: 'Living room', w: 1.2, style: 'opening', at: 0.2 },
          { a: 'Study', b: 'Hall', at: 0.3 },
          { a: 'Guest bedroom', b: 'Hall', at: 0.2 },
          { a: 'Guest bath', b: 'Guest bedroom', w: 0.8, at: 0.3 },
        ],
        stairs: [{ x: 10.9, y: 10.4, dir: N, width: 1.0, kind: 'straight', rail: 'steel', open: true }],
      },
      {
        name: 'First floor', elevation: 3, wallHeight: 2.85,
        rooms: [
          R('Bedroom 2', 'bedroom', 0, 0, 4.5, 4.5), R('Bath', 'bath', 4.5, 0, 9, 2.5), R('Upper hall', 'corridor', 4.5, 2.5, 9, 4.5),
          R('Master bedroom', 'bedroom', 0, 4.5, 6.5, 11), R('Master bath', 'bath', 6.5, 4.5, 9, 7), R('Walk-in wardrobe', 'store', 6.5, 7, 9, 11),
          R('Family room', 'living', 9, 0, 15, 3), R('Landing', 'corridor', 9, 3, 11.5, 11),
          R('Bedroom 3', 'bedroom', 11.5, 3, 15, 8), R('Bath 3', 'bath', 11.5, 8, 15, 11),
        ],
        doors: [
          { a: 'Upper hall', b: 'Landing', w: 1.2, style: 'opening' },
          { a: 'Bedroom 2', b: 'Upper hall' }, { a: 'Bath', b: 'Upper hall', w: 0.8 },
          { a: 'Master bedroom', b: 'Upper hall', at: 0.5 }, { a: 'Master bath', b: 'Master bedroom', w: 0.8 },
          { a: 'Walk-in wardrobe', b: 'Master bedroom', w: 0.8, style: 'opening' },
          { a: 'Family room', b: 'Landing', w: 1.2, style: 'opening', at: 0.3 },
          { a: 'Bedroom 3', b: 'Landing', at: 0.2 }, { a: 'Bath 3', b: 'Bedroom 3', w: 0.8, at: 0.3 },
        ],
      },
    ],
  },
  {
    id: 'flats', name: 'Apartment block', kind: 'Apartments', finish: 'warm', roof: 'flat',
    blurb: 'Four floors, two 2-bedroom flats a floor either side of a shared U stair, open kitchen and living in each.',
    floors: [0, 1, 2, 3].map(flatsFloor),
  },
  {
    id: 'mansion', name: 'Mansion with a double-height great room', kind: 'Mansion', finish: 'dark', roof: 'hip',
    blurb: 'A great room open to the gallery above, open stair with glass balustrade, guest suite, study, media room, garage and five bedrooms.',
    floors: [
      {
        name: 'Ground floor', elevation: 0, wallHeight: 3.2,
        rooms: [
          R('Kitchen', 'kitchen', 0, 0, 6, 6), R('Dining', 'dining', 6, 0, 11, 6), R('Laundry', 'store', 11, 0, 13, 3), R('Powder room', 'bath', 11, 3, 13, 6),
          R('Great room', 'living', 0, 6, 9, 14), R('Foyer', 'corridor', 9, 6, 13, 14), R('Hall', 'corridor', 13, 6, 22, 7.5),
          R('Guest suite', 'bedroom', 13, 0, 18, 6), R('Guest bath', 'bath', 18, 0, 22, 3), R('Media room', 'office', 18, 3, 22, 6),
          R('Study', 'office', 13, 7.5, 17, 14), R('Garage', 'garage', 17, 7.5, 22, 14),
        ],
        open: [['Kitchen', 'Dining'], ['Great room', 'Foyer']],
        doors: [
          { a: 'Foyer', b: 'out', side: 'S', w: 1.8, style: 'double', at: 0.6, main: true },
          { a: 'Great room', b: 'Kitchen', w: 3.6, style: 'opening' },
          { a: 'Great room', b: 'Dining', w: 2.4, style: 'opening' },
          { a: 'Foyer', b: 'Dining', w: 1.4, style: 'opening' },
          { a: 'Foyer', b: 'Powder room', w: 0.8 },
          { a: 'Laundry', b: 'Dining', w: 0.8 },
          { a: 'Foyer', b: 'Hall', w: 1.0, style: 'opening' },
          { a: 'Guest suite', b: 'Hall', at: 0.2 }, { a: 'Guest bath', b: 'Guest suite', w: 0.8 },
          { a: 'Media room', b: 'Hall' }, { a: 'Study', b: 'Hall', at: 0.25 }, { a: 'Garage', b: 'Hall', at: 0.2 },
          { a: 'Garage', b: 'out', side: 'S', w: 2.7, style: 'sliding' },
        ],
        stairs: [{ x: 9.8, y: 13.2, dir: N, width: 1.2, kind: 'straight', rail: 'glass', open: true }],
      },
      {
        name: 'First floor', elevation: 3.35, wallHeight: 3.0, rail: 'glass',
        rooms: [
          R('Master bedroom', 'bedroom', 0, 0, 9, 6), R('Master bath', 'bath', 9, 0, 13, 3.5), R('Upper hall', 'corridor', 9, 3.5, 13, 6),
          R('(void)', 'other', 0, 6, 9, 14, { void: true }), R('Gallery', 'corridor', 9, 6, 13, 14),
          R('Hall', 'corridor', 13, 6, 22, 7.5), R('Bedroom 2', 'bedroom', 13, 0, 18, 6), R('Bath 2', 'bath', 18, 0, 22, 3), R('Bedroom 3', 'bedroom', 18, 3, 22, 6),
          R('Bedroom 4', 'bedroom', 13, 7.5, 17.5, 14), R('Family lounge', 'living', 17.5, 7.5, 22, 14),
        ],
        open: [['Gallery', '(void)'], ['Gallery', 'Upper hall']],
        doors: [
          { a: 'Master bedroom', b: 'Upper hall' }, { a: 'Master bath', b: 'Master bedroom', w: 0.8 },
          { a: 'Gallery', b: 'Hall', w: 1.2, style: 'opening' },
          { a: 'Bedroom 2', b: 'Hall', at: 0.2 }, { a: 'Bath 2', b: 'Bedroom 2', w: 0.8 }, { a: 'Bedroom 3', b: 'Hall' },
          { a: 'Bedroom 4', b: 'Hall', at: 0.25 }, { a: 'Family lounge', b: 'Hall', at: 0.3 },
        ],
      },
    ],
  },
  {
    id: 'townhouse', name: 'Three-storey townhouse', kind: 'Townhouse', finish: 'gallery', roof: 'gable',
    blurb: 'A narrow plot used to the full: garage and kitchen-dining on the ground, living and study above, two bedrooms on top.',
    floors: [
      {
        name: 'Ground floor', elevation: 0, wallHeight: 2.85,
        rooms: [R('Kitchen', 'kitchen', 0, 0, 3.2, 7), R('Dining', 'dining', 3.2, 0, 6.5, 7), R('Garage', 'garage', 0, 7, 3.6, 14), R('Entrance hall', 'corridor', 3.6, 7, 6.5, 14)],
        open: [['Kitchen', 'Dining']],
        doors: [
          { a: 'Entrance hall', b: 'out', side: 'S', w: 1.0, at: 0.35, main: true },
          { a: 'Entrance hall', b: 'Dining', w: 1.2, style: 'opening', at: 0.3 },
          { a: 'Garage', b: 'Entrance hall', at: 0.2 },
          { a: 'Garage', b: 'out', side: 'S', w: 2.6, style: 'sliding' },
          { a: 'Dining', b: 'out', side: 'N', w: 2.4, style: 'sliding' },
        ],
        stairs: [{ x: 5.85, y: 13.3, dir: N, width: 1.0, kind: 'straight', rail: 'steel', open: true }],
      },
      {
        name: 'First floor', elevation: 3, wallHeight: 2.85,
        rooms: [R('Living room', 'living', 0, 0, 6.5, 7), R('Study', 'office', 0, 7, 3.6, 14), R('Landing', 'corridor', 3.6, 7, 6.5, 14)],
        doors: [{ a: 'Landing', b: 'Living room', w: 1.0, style: 'opening', at: 0.75 }, { a: 'Study', b: 'Landing', w: 0.85, at: 0.9 }],
        stairs: [{ x: 4.4, y: 7.7, dir: S, width: 0.95, kind: 'straight', rail: 'steel', open: true }],
      },
      {
        name: 'Second floor', elevation: 6, wallHeight: 2.85,
        rooms: [R('Main bedroom', 'bedroom', 0, 0, 6.5, 6), R('Bath', 'bath', 0, 6, 3.6, 9), R('Bedroom 2', 'bedroom', 0, 9, 3.6, 14), R('Landing', 'corridor', 3.6, 6, 6.5, 14)],
        doors: [{ a: 'Main bedroom', b: 'Landing', at: 0.7 }, { a: 'Bath', b: 'Landing', w: 0.8, at: 0.2 }, { a: 'Bedroom 2', b: 'Landing', w: 0.85, at: 0.85 }],
      },
    ],
  },
  {
    id: 'bungalow', name: 'Bungalow with a roof terrace', kind: 'Bungalow', finish: 'warm', roof: 'none',
    blurb: 'Single-storey living with two bedrooms, and a stair up to a roof lounge opening onto a decked terrace.',
    floors: [
      {
        name: 'Ground floor', elevation: 0, wallHeight: 2.85,
        rooms: [
          R('Kitchen', 'kitchen', 0, 0, 4, 4), R('Dining', 'dining', 4, 0, 7, 4), R('Living room', 'living', 0, 4, 7, 10), R('Hall', 'corridor', 7, 0, 9.5, 10),
          R('Main bedroom', 'bedroom', 9.5, 0, 16, 4.6), R('Passage', 'corridor', 9.5, 4.6, 16, 6), R('Bath', 'bath', 9.5, 6, 12, 10), R('Bedroom 2', 'bedroom', 12, 6, 16, 10),
        ],
        open: [['Kitchen', 'Dining'], ['Dining', 'Living room'], ['Kitchen', 'Living room']],
        doors: [
          { a: 'Hall', b: 'out', side: 'S', w: 0.9, at: 0.75, main: true },
          { a: 'Hall', b: 'Dining', w: 1.6, style: 'opening' },
          { a: 'Main bedroom', b: 'Hall', at: 0.8 }, { a: 'Passage', b: 'Hall', w: 1.0, style: 'opening' },
          { a: 'Bath', b: 'Passage', w: 0.8 }, { a: 'Bedroom 2', b: 'Passage', at: 0.4 },
        ],
        stairs: [{ x: 7.7, y: 9.35, dir: N, width: 1.0, kind: 'straight', rail: 'steel', open: true }],
      },
      {
        name: 'Roof terrace', elevation: 3, wallHeight: 2.7,
        rooms: [
          R('Roof terrace', 'other', 0, 0, 7, 10, { parapet: 1.1 }), R('Terrace N', 'other', 7, 0, 16, 4, { parapet: 1.1, noLabel: true }),
          R('Terrace E', 'other', 12, 4, 16, 10, { parapet: 1.1, noLabel: true }), R('Roof lounge', 'living', 7, 4, 12, 10),
        ],
        open: [['Roof terrace', 'Terrace N'], ['Terrace N', 'Terrace E']],
        doors: [
          { a: 'Roof lounge', b: 'Terrace N', w: 1.8, style: 'sliding', at: 0.25 },
          { a: 'Roof lounge', b: 'Terrace E', w: 2.4, style: 'sliding' },
        ],
      },
    ],
  },
]

export const demoById = (id: string) => DEMOS.find((d) => d.id === id)

/** floors and the floor area, for the demo cards */
export function demoFacts(d: BuildingDef) {
  const area = d.floors.reduce((t, f) => t + f.rooms.filter((r) => !r.void && !r.parapet).reduce((a, r) => a + (r.x1 - r.x0) * (r.y1 - r.y0), 0), 0)
  return { floors: d.floors.length, area: Math.round(area) }
}
export type { BuildingDef }
