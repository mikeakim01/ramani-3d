/**
 * Drag handles for roads, paths, walls, fences, hedges and planting zones in the
 * Environment Studio, in plan metres. The viewer draws them; the Studio edits with them.
 */
export interface Handle { x: number; y: number; kind: 'point' | 'insert' | 'move' | 'size'; i: number }

type P = { x: number; y: number }
/** round handles on the points, small ones between them, a square in the middle to move the whole line */
export function lineHandles(pts: P[]): Handle[] {
  const out: Handle[] = pts.map((q, i) => ({ x: q.x, y: q.y, kind: 'point', i }))
  for (let i = 0; i < pts.length - 1; i++) out.push({ x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2, kind: 'insert', i })
  // the move handle sits on the longest stretch, clear of its ends and of the "between" handle
  let best = 0, bl = -1
  for (let i = 0; i < pts.length - 1; i++) {
    const L = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
    if (L > bl) { bl = L; best = i }
  }
  if (pts.length > 1) {
    const p0 = pts[best], p1 = pts[best + 1]
    out.push({ x: p0.x + (p1.x - p0.x) * 0.28, y: p0.y + (p1.y - p0.y) * 0.28, kind: 'move', i: -1 })
  }
  return out
}

export function zoneCorners(z: { x: number; y: number; w: number; h: number; rot: number }): P[] {
  const c = Math.cos(z.rot), s = Math.sin(z.rot)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const a = (u * z.w) / 2, b = (v * z.h) / 2
    return { x: z.x + a * c - b * s, y: z.y + a * s + b * c }
  })
}

/** a square in the middle moves the zone; a diamond on a corner resizes it */
export function zoneHandles(z: { x: number; y: number; w: number; h: number; rot: number }): Handle[] {
  const k = zoneCorners(z)[2]
  return [{ x: z.x, y: z.y, kind: 'move', i: -1 }, { x: k.x, y: k.y, kind: 'size', i: 2 }]
}
