import { distTo, wallMask } from './detect'
import { findRooms, planOfPx } from './rooms'
import type { Project, Room, Wall } from './types'
import { len } from './types'

/**
 * How well does a reading of a plan match the drawing?
 *
 * The reference is the drawing's wall-thick ink (text, dimensions and door
 * swings removed). A candidate's walls are drawn at the same resolution,
 * leaving out the door and window openings, and the two are compared with a
 * small position tolerance:
 *   recall    = share of the drawing's wall ink the candidate covers
 *   precision = share of the candidate's walls that sit on wall ink
 *   rooms     = share of the room names that end up inside a closed room, times
 *               how close the number of closed rooms is to the number of names
 *               (stray strokes read as walls chop rooms into fragments)
 *   structure = share of wall length whose wall joins another wall at one end or
 *               both (real walls meet; scribbles and furniture float)
 * The ink terms alone would favour the pixel reading, which comes from the same ink,
 * so the room and structure terms carry half the weight.
 */

const MATCH_MAX = 700

export interface MatchRef {
  ref: Uint8Array
  /** the reference grown by the tolerance */
  refNear: Uint8Array
  W: number
  H: number
  k: number
  total: number
}

export interface MatchScore {
  score: number
  recall: number
  precision: number
  enclosed: number
  structure: number
  rooms: number
  /** reference pixels the candidate misses */
  missed: Uint8Array
  /** candidate pixels with no wall under them */
  extra: Uint8Array
}

export function buildMatchRef(src: HTMLCanvasElement | HTMLImageElement): MatchRef {
  const m = wallMask(src, { sensitivity: 1, style: 'auto' }, MATCH_MAX)
  const tol = Math.max(2, m.ht * 0.9)
  const refNear = grow(m.walls, m.W, m.H, tol)
  let total = 0
  for (let i = 0; i < m.walls.length; i++) total += m.walls[i]
  return { ref: m.walls, refNear, W: m.W, H: m.H, k: m.k, total }
}

function grow(mask: Uint8Array, W: number, H: number, r: number) {
  const d = distTo(mask, W, H, 1)
  const out = new Uint8Array(W * H)
  for (let i = 0; i < out.length; i++) out[i] = d[i] <= r ? 1 : 0
  return out
}

/** Pieces of a wall between its openings, as [s0, s1] distances from `a`. */
export function solidPieces(w: Wall) {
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

function rasterWalls(p: Project, W: number, H: number, k: number) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.strokeStyle = '#000'
  g.lineCap = 'butt'
  for (const w of p.walls) {
    const L = len(w)
    if (L < 1) continue
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
    g.lineWidth = Math.max(2, w.t * k)
    for (const [s0, s1] of solidPieces(w)) {
      g.beginPath()
      g.moveTo((w.a.x + ux * s0) * k, (w.a.y + uy * s0) * k)
      g.lineTo((w.a.x + ux * s1) * k, (w.a.y + uy * s1) * k)
      g.stroke()
    }
  }
  const d = g.getImageData(0, 0, W, H).data
  const m = new Uint8Array(W * H)
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 100 ? 1 : 0
  return m
}

export function scoreCandidate(ref: MatchRef, p: Project, rooms: Room[] = findRooms(planOfPx(p))): MatchScore {
  const { W, H, k } = ref
  const cand = rasterWalls(p, W, H, k)
  const tol = Math.max(2, Math.min(W, H) * 0.006)
  const candNear = grow(cand, W, H, tol + 1)
  let cTot = 0, cHit = 0, rHit = 0
  const missed = new Uint8Array(W * H)
  const extra = new Uint8Array(W * H)
  for (let i = 0; i < cand.length; i++) {
    if (cand[i]) {
      cTot++
      if (ref.refNear[i]) cHit++
      else extra[i] = 1
    }
    if (ref.ref[i]) {
      if (candNear[i]) rHit++
      else missed[i] = 1
    }
  }
  const recall = ref.total ? rHit / ref.total : 0
  const precision = cTot ? cHit / cTot : 0

  // room names that sit inside a closed room, one name per room
  let enclosed: number
  if (p.labels.length) {
    const used = new Set<string>()
    let inside = 0
    for (const l of p.labels) {
      const r = rooms.find((q) => !used.has(q.id) && q.rects.some((rc) => l.p.x >= rc.x && l.p.x <= rc.x + rc.w && l.p.y >= rc.y && l.p.y <= rc.y + rc.h))
      if (r) { used.add(r.id); inside++ }
    }
    const fit = rooms.length ? Math.min(p.labels.length, rooms.length) / Math.max(p.labels.length, rooms.length) : 0
    enclosed = (inside / p.labels.length) * (0.4 + 0.6 * fit)
  } else enclosed = Math.min(1, rooms.length / 4)

  const structure = connectedShare(p.walls)
  const score = cTot ? 0.25 * recall + 0.2 * precision + 0.3 * enclosed + 0.25 * structure : 0
  return { score, recall, precision, enclosed, structure, rooms: rooms.length, missed, extra }
}

/** Share of wall length in walls that touch another wall at either end. */
function connectedShare(walls: Wall[]) {
  let total = 0, joined = 0
  const near = (pt: { x: number; y: number }, self: Wall) =>
    walls.some((o) => {
      if (o === self) return false
      const L = len(o)
      if (L < 1) return false
      const ux = (o.b.x - o.a.x) / L, uy = (o.b.y - o.a.y) / L
      const sp = Math.min(L, Math.max(0, (pt.x - o.a.x) * ux + (pt.y - o.a.y) * uy))
      const tol = Math.max(6, (o.t + self.t) * 0.9)
      return Math.hypot(pt.x - (o.a.x + ux * sp), pt.y - (o.a.y + uy * sp)) <= tol
    })
  for (const w of walls) {
    const L = len(w)
    total += L
    if (near(w.a, w) || near(w.b, w)) joined += L
  }
  return total ? joined / total : 0
}

/**
 * A picture of a candidate drawn over the plan, for Claude to check:
 * faded plan, numbered walls in red, doors in blue, windows in cyan,
 * missed wall ink in yellow, walls with nothing under them in magenta.
 */
export async function overlayImage(img: HTMLCanvasElement | HTMLImageElement, p: Project, ref: MatchRef, m: MatchScore, maxSide = 1280): Promise<Blob> {
  const sw = 'naturalWidth' in img ? img.naturalWidth : img.width
  const sh = 'naturalHeight' in img ? img.naturalHeight : img.height
  const s = Math.min(1, maxSide / Math.max(sw, sh))
  const W = Math.round(sw * s), H = Math.round(sh * s)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, W, H)
  g.globalAlpha = 0.35
  g.drawImage(img, 0, 0, W, H)
  g.globalAlpha = 1

  // mismatch layers, scaled up from the match grid
  const layer = (mask: Uint8Array, rgba: [number, number, number, number]) => {
    const lc = document.createElement('canvas')
    lc.width = ref.W
    lc.height = ref.H
    const lg = lc.getContext('2d')!
    const id = lg.createImageData(ref.W, ref.H)
    for (let i = 0; i < mask.length; i++) if (mask[i]) id.data.set(rgba, i * 4)
    lg.putImageData(id, 0, 0)
    g.imageSmoothingEnabled = false
    g.drawImage(lc, 0, 0, W, H)
  }
  layer(m.missed, [255, 200, 0, 230])
  layer(m.extra, [230, 0, 200, 200])

  const f = s
  g.lineCap = 'butt'
  p.walls.forEach((w, i) => {
    const L = len(w)
    if (L < 1) return
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
    g.strokeStyle = 'rgba(212,0,0,.85)'
    g.lineWidth = Math.max(2, w.t * f * 0.6)
    for (const [s0, s1] of solidPieces(w)) {
      g.beginPath()
      g.moveTo((w.a.x + ux * s0) * f, (w.a.y + uy * s0) * f)
      g.lineTo((w.a.x + ux * s1) * f, (w.a.y + uy * s1) * f)
      g.stroke()
    }
    for (const o of w.openings) {
      g.strokeStyle = o.kind === 'door' ? '#0050ff' : '#00b8d9'
      g.lineWidth = Math.max(3, w.t * f * 0.9)
      g.beginPath()
      g.moveTo((w.a.x + ux * (o.at - o.w / 2)) * f, (w.a.y + uy * (o.at - o.w / 2)) * f)
      g.lineTo((w.a.x + ux * (o.at + o.w / 2)) * f, (w.a.y + uy * (o.at + o.w / 2)) * f)
      g.stroke()
    }
    // wall number
    const mx = ((w.a.x + w.b.x) / 2) * f, my = ((w.a.y + w.b.y) / 2) * f
    g.font = 'bold 13px sans-serif'
    const t = String(i)
    const tw = g.measureText(t).width + 6
    g.fillStyle = '#d40000'
    g.fillRect(mx - tw / 2, my - 8, tw, 16)
    g.fillStyle = '#fff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(t, mx, my + 1)
  })
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.85))
}
