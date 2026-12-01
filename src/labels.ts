import type { TextBox } from './ocr'
import type { Project, Room, RoomLabel, RoomType } from './types'
import { uid } from './types'

/**
 * Turning the text on a plan into room labels and a scale.
 *   - room names (English and Swahili) → labels with a room type
 *   - "3.5 × 4.2 m" room sizes and long dimension numbers (mm) → metres per pixel
 */

const TYPE_WORDS: [RegExp, RoomType][] = [
  [/\b(en[- ]?suite|ensuite|bath(room)?|toilet|w\.?c\.?|shower|powder|choo|bafu|msalani)\b/i, 'bath'],
  [/\b(master|bed ?room|bedroom|guest|kids|nursery|chumba(?: cha kulala)?|br\d*)\b/i, 'bedroom'],
  [/\b(kitchen|kitchenette|jiko|pantry)\b/i, 'kitchen'],
  [/\b(dining|dinning|chakula)\b/i, 'dining'],
  [/\b(living|lounge|family|sitting|sebule|tv room|great room)\b/i, 'living'],
  [/\b(office|study|den|library|ofisi)\b/i, 'office'],
  [/\b(corridor|hall(way)?|passage|lobby|foyer|entry|entrance hall|ujia|korido)\b/i, 'corridor'],
  [/\b(garage|car ?port|parking|maegesho)\b/i, 'garage'],
  [/\b(store|storage|stoo|linen|closet|wardrobe|w\.?i\.?r|laundry|utility|dobi)\b/i, 'store'],
  [/\b(porch|veranda|verandah|varanda|balcony|terrace|deck|patio|baraza)\b/i, 'other'],
]

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s*[x×X*]\s*(\d+(?:[.,]\d+)?)\s*(mm|m)?\b/
const MM_RE = /^\d{3,6}$/

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Wc|Tv)\b/g, (m) => m.toUpperCase())

export interface ReadLabels {
  labels: RoomLabel[]
  sizes: { a: number; b: number; x: number; y: number }[]
  dims: { mm: number; x: number; y: number; w: number }[]
}

export function interpret(texts: TextBox[]): ReadLabels {
  const labels: RoomLabel[] = []
  const sizes: ReadLabels['sizes'] = []
  const dims: ReadLabels['dims'] = []
  for (const t of texts) {
    const raw = t.text.replace(/[|_~`'"“”]/g, ' ').replace(/\s+/g, ' ').trim()
    const cx = (t.x0 + t.x1) / 2, cy = (t.y0 + t.y1) / 2
    const sz = raw.match(SIZE_RE)
    if (sz) {
      let a = parseFloat(sz[1].replace(',', '.')), b = parseFloat(sz[2].replace(',', '.'))
      if (sz[3] === 'mm' || (a > 100 && b > 100)) { a /= 1000; b /= 1000 }
      if (a > 0.5 && b > 0.5 && a < 60 && b < 60) sizes.push({ a, b, x: cx, y: cy })
    }
    const digits = raw.replace(/[\s,.]/g, '')
    if (MM_RE.test(digits) && !/[a-z]/i.test(raw)) {
      const mm = parseInt(digits, 10)
      if (mm >= 300 && mm <= 200000) dims.push({ mm, x: cx, y: cy, w: t.x1 - t.x0 })
      continue
    }
    for (const [re, type] of TYPE_WORDS) {
      if (!re.test(raw)) continue
      // keep the words of the name, drop sizes, areas and notes
      const name = raw
        .replace(SIZE_RE, '')
        .replace(/\d+(?:[.,]\d+)?\s*(m²|m2|sq\.? ?m|sqm)/gi, '')
        .replace(/\b\d+(?:[.,]\d+)?\s*m\b.*$/i, '')
        .replace(/[^A-Za-z0-9\- ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^[-\s]+|[-\s]+$/g, '')
      if (name.length < 2) break
      labels.push({ id: uid('l'), name: titleCase(name).slice(0, 32), type, p: { x: cx, y: cy } })
      break
    }
  }
  return { labels, sizes, dims }
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}

/**
 * Metres per pixel from the text, or null.
 *   1. Overall dimension: the largest mm number above or below the building ≈ its outside width.
 *   2. Room sizes: "3.5 × 4.2 m" against the room it sits in.
 * The two are cross-checked; `guess` (from wall thickness) rejects anything far off.
 */
export function scaleFromText(r: ReadLabels, p: Project, rooms: Room[], guess: number): { scale: number; note: string } | null {
  const ext = outerBox(p)
  const ests: { s: number; note: string }[] = []
  if (ext) {
    const W = ext.x1 - ext.x0
    const outside = r.dims.filter((d) => (d.y < ext.y0 || d.y > ext.y1) && d.x > ext.x0 - W * 0.1 && d.x < ext.x1 + W * 0.1)
    const big = outside.sort((a, b) => b.mm - a.mm)[0]
    if (big) ests.push({ s: big.mm / 1000 / W, note: `from the ${(big.mm / 1000).toFixed(2)} m overall dimension` })
  }
  const roomEsts: number[] = []
  for (const s of r.sizes) {
    const room = rooms.find((q) => q.rects.some((rc) => s.x >= rc.x && s.x <= rc.x + rc.w && s.y >= rc.y && s.y <= rc.y + rc.h))
    if (!room) continue
    const bw = room.bbox.x1 - room.bbox.x0, bh = room.bbox.y1 - room.bbox.y0
    // labels list the longer side first or the width first; pick the pairing that fits
    const p1 = [s.a / bw, s.b / bh], p2 = [s.b / bw, s.a / bh]
    const spread = (q: number[]) => Math.abs(q[0] - q[1]) / Math.max(q[0], q[1])
    const best = spread(p1) <= spread(p2) ? p1 : p2
    if (spread(best) < 0.25) roomEsts.push((best[0] + best[1]) / 2)
  }
  if (roomEsts.length >= 2) ests.push({ s: median(roomEsts), note: `from ${roomEsts.length} room sizes on the drawing` })
  const ok = ests.filter((e) => isFinite(e.s) && e.s > guess * 0.35 && e.s < guess * 2.8)
  if (!ok.length) return null
  if (ok.length === 2 && Math.abs(ok[0].s - ok[1].s) / ok[1].s < 0.15) return { scale: ok[0].s, note: `${ok[0].note}, matches the room sizes` }
  return { scale: ok[0].s, note: ok[0].note }
}

function outerBox(p: Project) {
  if (!p.walls.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const w of p.walls) {
    const h = w.t / 2
    x0 = Math.min(x0, w.a.x - h, w.b.x - h)
    y0 = Math.min(y0, w.a.y - h, w.b.y - h)
    x1 = Math.max(x1, w.a.x + h, w.b.x + h)
    y1 = Math.max(y1, w.a.y + h, w.b.y + h)
  }
  return { x0, y0, x1, y1 }
}
