import type { Level, PlanPx, Underlay } from './model'
import type { RoomLabel, RoomType, Pt, Room, Wall } from './types'
import { pointAt, dirOf } from './types'

/**
 * What room finding needs: walls and labels in some plan unit, how many metres one unit is,
 * and the grid cell (in plan units). Plan reading passes drawing pixels; the app passes metres.
 */
export interface RoomPlan { walls: Wall[]; labels: RoomLabel[]; unit: number; cell: number }

/** grid cell as the drawing's long side / 440, at least 2 px (the same grid as before the metre model) */
const cellPx = (w: number, h: number) => Math.max(2, Math.ceil(Math.max(w, h) / 440))

export const planOfPx = (p: PlanPx): RoomPlan => ({ walls: p.walls, labels: p.labels, unit: p.scale, cell: cellPx(p.imgW, p.imgH) })
export const planOfLevel = (lv: Level, u: Underlay): RoomPlan => ({
  walls: lv.walls, labels: lv.labels, unit: 1,
  // no drawing (blank canvas): 5 cm cells
  cell: u.w && u.h ? cellPx(u.w, u.h) * u.mPerPx : 0.05,
})

/**
 * Rooms are the closed spaces between walls. Walls (openings included, so
 * doorways do not leak) are painted onto a coarse grid, the outside is
 * flooded from the sheet edge, and every remaining pocket is a room. A
 * label inside a pocket names it.
 */
interface Grid { cell: number; ox: number; oy: number; GW: number; GH: number; blocked: Uint8Array; comp: Int32Array }

function buildGrid(p: RoomPlan): Grid {
  const cell = p.cell
  // the grid covers the walls with a margin, so the outside can be flooded from its edge
  let mx0 = Infinity, my0 = Infinity, mx1 = -Infinity, my1 = -Infinity
  for (const w of p.walls) for (const q of [w.a, w.b]) { mx0 = Math.min(mx0, q.x - w.t); my0 = Math.min(my0, q.y - w.t); mx1 = Math.max(mx1, q.x + w.t); my1 = Math.max(my1, q.y + w.t) }
  const pad = cell * 3
  const ox = Math.min(0, mx0 - pad), oy = Math.min(0, my0 - pad)
  const GW = Math.ceil((mx1 + pad - ox) / cell) + 2, GH = Math.ceil((my1 + pad - oy) / cell) + 2
  const blocked = new Uint8Array(GW * GH)
  const cx = (i: number) => (i - 1 + 0.5) * cell
  for (const w0 of p.walls) {
    // work relative to the grid origin
    const w = { ...w0, a: { x: w0.a.x - ox, y: w0.a.y - oy }, b: { x: w0.b.x - ox, y: w0.b.y - oy } }
    const r = Math.max(w.t / 2, cell * 0.75)
    const x0 = Math.max(0, Math.floor((Math.min(w.a.x, w.b.x) - r) / cell)), x1 = Math.min(GW - 1, Math.ceil((Math.max(w.a.x, w.b.x) + r) / cell) + 2)
    const y0 = Math.max(0, Math.floor((Math.min(w.a.y, w.b.y) - r) / cell)), y1 = Math.min(GH - 1, Math.ceil((Math.max(w.a.y, w.b.y) + r) / cell) + 2)
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y
    const L2 = dx * dx + dy * dy || 1
    for (let gy = y0; gy <= y1; gy++)
      for (let gx = x0; gx <= x1; gx++) {
        const px = cx(gx), py = cx(gy)
        const t = Math.max(0, Math.min(1, ((px - w.a.x) * dx + (py - w.a.y) * dy) / L2))
        const qx = w.a.x + dx * t, qy = w.a.y + dy * t
        const d = Math.hypot(px - qx, py - qy)
        if (t <= 0 || t >= 1 ? d <= r * 1.15 : d <= r) blocked[gy * GW + gx] = 1
      }
  }
  const comp = new Int32Array(GW * GH).fill(-1)
  const g: Grid = { cell, ox, oy, GW, GH, blocked, comp }
  for (let x = 0; x < GW; x++) for (const y of [0, GH - 1]) { const i = y * GW + x; if (!blocked[i] && comp[i] < 0) flood(g, i, 0) }
  for (let y = 0; y < GH; y++) for (const x of [0, GW - 1]) { const i = y * GW + x; if (!blocked[i] && comp[i] < 0) flood(g, i, 0) }
  return g
}

function flood(g: Grid, start: number, id: number) {
  const { GW, GH, blocked, comp } = g
  const stack = [start]
  comp[start] = id
  const cells: number[] = []
  while (stack.length) {
    const i = stack.pop()!
    cells.push(i)
    const x = i % GW, y = (i / GW) | 0
    if (x > 0 && !blocked[i - 1] && comp[i - 1] < 0) { comp[i - 1] = id; stack.push(i - 1) }
    if (x < GW - 1 && !blocked[i + 1] && comp[i + 1] < 0) { comp[i + 1] = id; stack.push(i + 1) }
    if (y > 0 && !blocked[i - GW] && comp[i - GW] < 0) { comp[i - GW] = id; stack.push(i - GW) }
    if (y < GH - 1 && !blocked[i + GW] && comp[i + GW] < 0) { comp[i + GW] = id; stack.push(i + GW) }
  }
  return cells
}

const cellAt = (g: Grid, x: number, y: number) => {
  const gx = Math.floor((x - g.ox) / g.cell) + 1, gy = Math.floor((y - g.oy) / g.cell) + 1
  if (gx < 0 || gy < 0 || gx >= g.GW || gy >= g.GH) return -1
  return gy * g.GW + gx
}

const TYPE_RANK: RoomType[] = ['living', 'kitchen', 'dining', 'bedroom', 'office', 'bath', 'garage', 'store', 'corridor', 'other']

export function findRooms(p: RoomPlan): Room[] {
  if (!p.walls.length) return []
  const g = buildGrid(p)
  const { cell, GW, GH, blocked, comp } = g
  const cellM2 = (cell * p.unit) ** 2
  const rooms: Room[] = []
  let nextId = 1
  for (let i = 0; i < GW * GH; i++) {
    if (blocked[i] || comp[i] >= 0) continue
    const id = nextId++
    const cells = flood(g, i, id)
    const area = cells.length * cellM2
    if (area < 1.0) continue
    const rowsMap = new Map<number, number[]>()
    let sx = 0, sy = 0, bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9
    for (const c of cells) {
      const x = c % GW, y = (c / GW) | 0
      if (!rowsMap.has(y)) rowsMap.set(y, [])
      rowsMap.get(y)!.push(x)
      sx += x; sy += y
      bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y)
    }
    const open = new Map<string, { x: number; y: number; w: number; h: number }>()
    const rects: { x: number; y: number; w: number; h: number }[] = []
    const ys = [...rowsMap.keys()].sort((a, b) => a - b)
    let prevY = -10
    for (const y of ys) {
      const xs = rowsMap.get(y)!.sort((a, b) => a - b)
      const spans: [number, number][] = []
      let s = xs[0], e = xs[0]
      for (let j = 1; j < xs.length; j++) { if (xs[j] === e + 1) e = xs[j]; else { spans.push([s, e]); s = e = xs[j] } }
      spans.push([s, e])
      const seen = new Set<string>()
      for (const [a, b] of spans) {
        const key = `${a}:${b}`
        seen.add(key)
        const r = open.get(key)
        if (r && prevY === y - 1) r.h++
        else {
          if (r) rects.push(r)
          open.set(key, { x: a, y, w: b - a + 1, h: 1 })
        }
      }
      for (const [key, r] of [...open]) if (!seen.has(key)) { rects.push(r); open.delete(key) }
      prevY = y
    }
    rects.push(...open.values())
    const toX = (v: number) => g.ox + (v - 1) * cell, toY = (v: number) => g.oy + (v - 1) * cell
    const room: Room = {
      id: `r${id}`,
      name: '',
      type: 'other',
      labelId: null,
      rects: rects.map((r) => ({ x: toX(r.x), y: toY(r.y), w: r.w * cell, h: r.h * cell })),
      area,
      bbox: { x0: toX(bx0), y0: toY(by0), x1: toX(bx1 + 1), y1: toY(by1 + 1) },
      centroid: { x: toX(sx / cells.length + 0.5), y: toY(sy / cells.length + 0.5) },
    }
    // an open-plan space can hold several names: lead with the main room, keep one companion
    const inside = p.labels.filter((l) => {
      const c = cellAt(g, l.p.x, l.p.y)
      return c >= 0 && comp[c] === id
    })
    if (inside.length) {
      const rank = (t: RoomType) => TYPE_RANK.indexOf(t)
      const sorted = [...inside].sort((a, b) => rank(a.type) - rank(b.type))
      const lead = sorted[0]
      const second = sorted.find((l) => l !== lead && l.type !== 'corridor' && l.type !== 'other')
      room.name = second ? `${lead.name} + ${second.name}` : lead.name
      room.type = lead.type
      room.labelId = lead.id
      // named rooms keep their identity across edits: the id follows the label
      room.id = `room-${lead.id}`
    }
    rooms.push(room)
  }
  rooms.sort((a, b) => b.area - a.area)
  let n = 1
  for (const r of rooms) if (!r.name) r.name = `Room ${n++}`
  return rooms
}

/** Fraction of the walls' bounding box that ends up inside closed rooms (0–1). */
export function roomCoverage(p: RoomPlan, rooms: Room[]) {
  if (!p.walls.length) return 0
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
  for (const w of p.walls) for (const q of [w.a, w.b]) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
  const box = Math.max(1, (x1 - x0) * (y1 - y0))
  const inside = rooms.reduce((a, r) => a + r.rects.reduce((b, q) => b + q.w * q.h, 0), 0)
  return Math.min(1, inside / box)
}

export interface ExteriorDoor { wallId: string; openingId: string; c: Pt; out: Pt; width: number }

/** Doors with the outside on one side and a room on the other: the candidates for the main entrance. */
export function exteriorDoors(p: RoomPlan): ExteriorDoor[] {
  if (!p.walls.length) return []
  const g = buildGrid(p)
  const out: ExteriorDoor[] = []
  for (const w of p.walls) {
    const d = dirOf(w)
    const n = { x: -d.y, y: d.x }
    for (const o of w.openings) {
      if (o.kind !== 'door') continue
      const c = pointAt(w, o.at)
      const off = w.t / 2 + g.cell * 2.5
      const sideA = cellAt(g, c.x + n.x * off, c.y + n.y * off)
      const sideB = cellAt(g, c.x - n.x * off, c.y - n.y * off)
      const aOut = sideA < 0 || g.comp[sideA] === 0
      const bOut = sideB < 0 || g.comp[sideB] === 0
      if (aOut === bOut) continue
      out.push({ wallId: w.id, openingId: o.id, c, out: aOut ? n : { x: -n.x, y: -n.y }, width: o.w })
    }
  }
  return out
}
