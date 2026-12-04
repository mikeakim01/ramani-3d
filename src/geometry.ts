/**
 * Plan geometry shared by the editor, room finder, roof, furniture and scoring.
 * Unit-agnostic: works the same on drawing pixels and on metres.
 */
import type { Pt, Room, Wall } from './types'

export const len = (w: Wall) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)

/** unit vector from a to b ({0,0} for a zero-length wall) */
export const dirOf = (w: Wall) => {
  const L = len(w) || 1
  return { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }
}

/** the point s along the wall from a */
export const pointAt = (w: Wall, s: number): Pt => {
  const d = dirOf(w)
  return { x: w.a.x + d.x * s, y: w.a.y + d.y * s }
}

/** distance from p to segment ab, the position along it, and the nearest point */
export function projectOnSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y
  const L2 = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2))
  const q = { x: a.x + dx * t, y: a.y + dy * t }
  return { d: Math.hypot(p.x - q.x, p.y - q.y), s: t * Math.sqrt(L2), q }
}

/** Pieces of a wall between its openings, as [s0, s1] distances from `a`. */
export function solidPieces(w: Wall): [number, number][] {
  const L = len(w)
  const cuts = w.openings.map((o) => [Math.max(0, o.at - o.w / 2), Math.min(L, o.at + o.w / 2)] as const).sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  let s = 0
  for (const [c0, c1] of cuts) {
    if (c0 > s) out.push([s, c0])
    s = Math.max(s, c1)
  }
  if (s < L) out.push([s, L])
  return out
}

export interface Bounds { x0: number; y0: number; x1: number; y1: number }

/**
 * Bounding box of the walls' end points. With `withThickness`, grown by each
 * wall's thickness so the box covers the drawn wall. null when there are no walls.
 */
export function wallBounds(walls: Wall[], withThickness = false): Bounds | null {
  if (!walls.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const w of walls) {
    const t = withThickness ? w.t : 0
    for (const q of [w.a, w.b]) {
      x0 = Math.min(x0, q.x - t); y0 = Math.min(y0, q.y - t)
      x1 = Math.max(x1, q.x + t); y1 = Math.max(y1, q.y + t)
    }
  }
  return { x0, y0, x1, y1 }
}

/** is p inside one of the room's rectangles (edges included) */
export const inRoom = (r: Pick<Room, 'rects'>, p: Pt) =>
  r.rects.some((rc) => p.x >= rc.x && p.x <= rc.x + rc.w && p.y >= rc.y && p.y <= rc.y + rc.h)

/** the first room containing p, optionally skipping some */
export const roomAt = <R extends Pick<Room, 'rects'>>(rooms: R[], p: Pt, skip?: (r: R) => boolean) =>
  rooms.find((r) => !skip?.(r) && inRoom(r, p))

/** Half the thickness of a wall that this wall's end runs into (its inner face), or 0 at a free end. */
export function endInset(w: Wall, end: 'a' | 'b', walls: Wall[]): number {
  let r = 0
  for (const o of walls) {
    if (o === w || o.id === w.id) continue
    const pr = projectOnSeg(w[end], o.a, o.b)
    if (pr.d <= Math.max(w.t, o.t) * 0.75 + 0.02) r = Math.max(r, o.t / 2)
  }
  return r
}

/**
 * The clear stretch of wall around position `at` (metres from w.a) that an opening
 * can use: from the face of the wall at each end, or the next opening, whichever is nearer.
 * `skip` leaves one opening out (the one being placed or moved).
 */
export function freeStretch(w: Wall, at: number, walls: Wall[], skip?: string): { lo: number; hi: number } {
  const L = len(w)
  let lo = endInset(w, 'a', walls), hi = L - endInset(w, 'b', walls)
  for (const o of w.openings) {
    if (o.id === skip) continue
    const o0 = o.at - o.w / 2, o1 = o.at + o.w / 2
    if (o1 <= at && o1 > lo) lo = o1
    if (o0 >= at && o0 < hi) hi = o0
  }
  return { lo, hi }
}

/** Screen words for a wall's two ends: left/right for walls that run across, top/bottom for walls that run down. */
export function endNames(w: Wall): { a: string; b: string } {
  const across = Math.abs(w.b.x - w.a.x) >= Math.abs(w.b.y - w.a.y)
  if (across) return w.a.x <= w.b.x ? { a: 'left', b: 'right' } : { a: 'right', b: 'left' }
  return w.a.y <= w.b.y ? { a: 'top', b: 'bottom' } : { a: 'bottom', b: 'top' }
}
