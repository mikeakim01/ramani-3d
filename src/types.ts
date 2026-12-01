/** Plan model. All geometry is in plan-image pixels; `scale` (metres per pixel) turns it into metres. */

export interface Pt { x: number; y: number }

export type OpeningKind = 'door' | 'window'
export interface Opening {
  id: string
  kind: OpeningKind
  /** distance from wall start (a) to the opening's centre, px */
  at: number
  /** opening width, px */
  w: number
}

export interface Wall {
  id: string
  a: Pt
  b: Pt
  /** thickness, px */
  t: number
  openings: Opening[]
}

export type RoomType = 'living' | 'bedroom' | 'kitchen' | 'dining' | 'bath' | 'office' | 'corridor' | 'garage' | 'store' | 'other'

export const ROOM_TYPES: { id: RoomType; label: string; color: string }[] = [
  { id: 'living', label: 'Living', color: '#f2b86b' },
  { id: 'bedroom', label: 'Bedroom', color: '#9db7ff' },
  { id: 'kitchen', label: 'Kitchen', color: '#7fd3b0' },
  { id: 'dining', label: 'Dining', color: '#f59f8f' },
  { id: 'bath', label: 'Bath / WC', color: '#8fd8ef' },
  { id: 'office', label: 'Office / Study', color: '#c7a6f2' },
  { id: 'corridor', label: 'Corridor / Hall', color: '#d7d3c9' },
  { id: 'garage', label: 'Garage', color: '#b8bcc4' },
  { id: 'store', label: 'Store', color: '#cdbf9e' },
  { id: 'other', label: 'Other', color: '#e2e2dc' },
]
export const roomColor = (t: RoomType) => ROOM_TYPES.find((r) => r.id === t)?.color ?? '#e2e2dc'

/** A label the user (or Claude) put on the plan; rooms are found by flood fill and take the label inside them. */
export interface RoomLabel {
  id: string
  p: Pt
  name: string
  type: RoomType
}

/** A room found by flood fill (derived, never stored). */
export interface Room {
  id: string
  name: string
  type: RoomType
  labelId: string | null
  /** cell rectangles (px) that tile the room */
  rects: { x: number; y: number; w: number; h: number }[]
  area: number // m²
  bbox: { x0: number; y0: number; x1: number; y1: number }
  centroid: Pt
}

export interface Project {
  name: string
  /** plan image as a data URL (PNG/JPEG) */
  image: string | null
  imgW: number
  imgH: number
  /** metres per pixel */
  scale: number
  scaleNote: string
  walls: Wall[]
  labels: RoomLabel[]
  wallHeight: number
  /** the main entrance door */
  entrance: { wallId: string; openingId: string } | null
}

export const emptyProject = (): Project => ({
  name: 'Untitled plan',
  image: null,
  imgW: 1000,
  imgH: 700,
  scale: 0.02,
  scaleNote: 'Not set — use the Scale tool',
  walls: [],
  labels: [],
  wallHeight: 2.8,
  entrance: null,
})

let idn = 0
export const uid = (p = 'w') => `${p}${Date.now().toString(36)}${(idn++).toString(36)}`

export const len = (w: Wall) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
export const dirOf = (w: Wall) => {
  const L = len(w) || 1
  return { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L }
}
export const pointAt = (w: Wall, s: number): Pt => {
  const d = dirOf(w)
  return { x: w.a.x + d.x * s, y: w.a.y + d.y * s }
}

/** distance from p to segment ab, plus the position along it */
export function projectOnSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y
  const L2 = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2))
  const q = { x: a.x + dx * t, y: a.y + dy * t }
  return { d: Math.hypot(p.x - q.x, p.y - q.y), s: t * Math.sqrt(L2), q }
}

/** Default sizes in metres */
export const DEFAULTS = { door: 0.9, window: 1.2, wallT: 0.2, sill: 0.9, head: 2.1 }
