import type { TextBox } from './ocr'
import type { Project, Room, RoomLabel, RoomType } from './types'
import { uid } from './types'
import { roomAt } from './geometry'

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
const AREA_RE = /(\d+(?:[.,]\d+)?)\s*(?:m²|m2|sq\.? ?m|sqm)(?![a-z])/i
/** words on a plan that are never a room's name */
/** spaces with no floor of their own, whatever room they mention ("void over foyer") */
const NO_FLOOR = /\b(void|double[- ]height|open (to |over |above )?(the )?(below|above|foyer|loggia|hall|living)|opening above|risers?|treads?)\b/i
const NOT_ROOM = /\b(shaft|duct|hatch|plan|floor|level|scale|north|up|dn|down|section|elevation|drawing|sheet|title|project|client|date|rev|revision|notes?|drawn|checked|approved|dwg|nts|ffl|sfl|ceiling|beam|column|slab|existing|proposed|line|boundary|setback|plot|site|road|street|key|legend|grid|datum|typ|ref)\b/i

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Wc|Tv)\b/g, (m) => m.toUpperCase())

export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface ReadLabels {
  labels: RoomLabel[]
  sizes: { a: number; b: number; x: number; y: number }[]
  /** dimension numbers, in metres, with the size of their text */
  dims: { m: number; x: number; y: number; w: number; h: number }[]
  /** room areas written on the plan ("33.0 m²") */
  areas: { m2: number; x: number; y: number }[]
}

/** A dimension figure in metres: "33.00" / "4,25" are metres, "14000" / "14 000" / "1,200" are millimetres. */
export function dimMetres(raw: string): number | null {
  const s = raw.replace(/\s*(mm|m)$/i, '').trim()
  const unit = /mm$/i.test(raw.trim()) ? 'mm' : /\dm$/i.test(raw.trim().replace(/\s+/g, '')) ? 'm' : ''
  let m: RegExpMatchArray | null
  if ((m = s.match(/^(\d{1,3})[.,](\d{1,2})$/))) return unit === 'mm' ? null : parseFloat(`${m[1]}.${m[2]}`)
  if ((m = s.match(/^\d{1,3}(?:[ ,.]\d{3})+$/)) || (m = s.match(/^\d{3,6}$/))) {
    const v = parseInt(s.replace(/[ ,.]/g, ''), 10)
    if (unit === 'm') return null
    return v >= 300 && v <= 200000 ? v / 1000 : null
  }
  if (unit === 'm' && (m = s.match(/^(\d{1,3})$/))) return parseInt(m[1], 10)
  return null
}

/**
 * Text → labels, room sizes, dimensions and areas.
 * With `inside` (the building's outline), text outside it is never a room, and
 * any short name inside it is one, even a word this list does not know ("Loggia").
 */
export function interpret(texts: TextBox[], opt: { inside?: Box | null } = {}): ReadLabels {
  const labels: RoomLabel[] = []
  const sizes: ReadLabels['sizes'] = []
  const dims: ReadLabels['dims'] = []
  const areas: ReadLabels['areas'] = []
  const box = opt.inside
  for (const t of texts) {
    const raw = t.text.replace(/[|_~`'"“”]/g, ' ').replace(/\s+/g, ' ').trim()
    const cx = (t.x0 + t.x1) / 2, cy = (t.y0 + t.y1) / 2
    const inBuilding = !box || (cx > box.x0 && cx < box.x1 && cy > box.y0 && cy < box.y1)
    const sz = raw.match(SIZE_RE)
    if (sz) {
      let a = parseFloat(sz[1].replace(',', '.')), b = parseFloat(sz[2].replace(',', '.'))
      if (sz[3] === 'mm' || (a > 100 && b > 100)) { a /= 1000; b /= 1000 }
      if (a > 0.5 && b > 0.5 && a < 60 && b < 60) sizes.push({ a, b, x: cx, y: cy })
    }
    const ar = raw.match(AREA_RE)
    if (ar) {
      const m2 = parseFloat(ar[1].replace(',', '.'))
      if (m2 >= 1 && m2 <= 2000 && inBuilding) areas.push({ m2, x: cx, y: cy })
    }
    if (!/[a-z]{2}/i.test(raw.replace(/\bmm?\b/gi, ''))) {
      const m = dimMetres(raw)
      if (m !== null && m >= 0.3 && m <= 200) dims.push({ m, x: cx, y: cy, w: t.x1 - t.x0, h: t.y1 - t.y0 })
      continue
    }
    if (!inBuilding) continue
    // keep the words of the name, drop sizes, areas and notes
    const name = raw
      .split(/\s+[·•|–—]\s+/)[0]
      .replace(SIZE_RE, '')
      .replace(new RegExp(AREA_RE.source, 'gi'), '')
      .replace(/\b\d+(?:[.,]\d+)?\s*m\b.*$/i, '')
      .replace(/[^A-Za-z0-9\- ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[-\s]+|[-\s]+$/g, '')
    if (name.length < 2 || NO_FLOOR.test(name)) continue
    const known = TYPE_WORDS.find(([re]) => re.test(name))
    if (!known) {
      if (/^\d/.test(name)) continue
      // an unknown word is a room only inside the building, short, wordlike and confidently read
      if (!box || NOT_ROOM.test(name) || name.length > 28 || name.split(' ').length > 4) continue
      if (!/[a-z]{4}/i.test(name) || !/[aeiou]/i.test(name) || (t.conf ?? 100) < 70) continue
    }
    labels.push({ id: uid('l'), name: titleCase(name).slice(0, 32), type: known ? known[1] : 'other', p: { x: cx, y: cy } })
  }
  return { labels, sizes, dims, areas }
}

/**
 * Walls that are really lettering: most of their length lies under the text
 * the PDF or text recognition found (a title in big bold type, a drawing number).
 */
export function dropTextWalls<W extends { a: { x: number; y: number }; b: { x: number; y: number }; t: number }>(walls: W[], texts: TextBox[]): W[] {
  const boxes = texts
    .filter((t) => /[A-Za-z0-9]/.test(t.text))
    .map((t) => { const p = (t.y1 - t.y0) * 0.3 + 1; return { x0: t.x0 - p, y0: t.y0 - p, x1: t.x1 + p, y1: t.y1 + p } })
  if (!boxes.length) return walls
  return walls.filter((w) => {
    const n = 24
    let hit = 0
    for (let i = 0; i <= n; i++) {
      const x = w.a.x + ((w.b.x - w.a.x) * i) / n, y = w.a.y + ((w.b.y - w.a.y) * i) / n
      if (boxes.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) hit++
    }
    return hit / (n + 1) < 0.5
  })
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}

/**
 * Metres per pixel from the text, or null.
 *   1. Overall dimensions: the largest figure above or below the building ≈ its outside width,
 *      the largest beside it ≈ its outside depth.
 *   2. Room sizes: "3.5 × 4.2 m" against the room it sits in.
 *   3. Room areas: "33.0 m²" against the area of the room it sits in.
 * The estimates are cross-checked; `guess` (from wall thickness) rejects anything far off.
 */
export function scaleFromText(r: ReadLabels, p: Project, rooms: Room[], guess: number): { scale: number; note: string } | null {
  const ext = outerBox(p)
  const ests: { s: number; note: string; w: number }[] = []
  if (ext) {
    const W = ext.x1 - ext.x0, H = ext.y1 - ext.y0
    const across = r.dims.filter((d) => (d.y < ext.y0 || d.y > ext.y1) && d.x > ext.x0 - W * 0.1 && d.x < ext.x1 + W * 0.1)
    const beside = r.dims.filter((d) => (d.x < ext.x0 || d.x > ext.x1) && d.y > ext.y0 - H * 0.1 && d.y < ext.y1 + H * 0.1)
    const bw = [...across].sort((a, b) => b.m - a.m)[0]
    const bh = [...beside].sort((a, b) => b.m - a.m)[0]
    const sw = bw ? bw.m / W : NaN, sh = bh ? bh.m / H : NaN
    if (bw && bh && Math.abs(sw - sh) / Math.max(sw, sh) < 0.03)
      ests.push({ s: (sw + sh) / 2, note: `from the ${bw.m.toFixed(2)} × ${bh.m.toFixed(2)} m overall dimensions`, w: 3 })
    else {
      // the two disagree (a porch or a stray line widens one side): both go in, the others decide
      if (bw) ests.push({ s: sw, note: `from the ${bw.m.toFixed(2)} m overall dimension`, w: 2.1 })
      if (bh) ests.push({ s: sh, note: `from the ${bh.m.toFixed(2)} m overall dimension`, w: 2 })
    }
  }
  const roomEsts: number[] = []
  for (const s of r.sizes) {
    const room = roomAt(rooms, s)
    if (!room) continue
    const bw = room.bbox.x1 - room.bbox.x0, bh = room.bbox.y1 - room.bbox.y0
    // labels list the longer side first or the width first; pick the pairing that fits
    const p1 = [s.a / bw, s.b / bh], p2 = [s.b / bw, s.a / bh]
    const spread = (q: number[]) => Math.abs(q[0] - q[1]) / Math.max(q[0], q[1])
    const best = spread(p1) <= spread(p2) ? p1 : p2
    if (spread(best) < 0.25) roomEsts.push((best[0] + best[1]) / 2)
  }
  if (roomEsts.length >= 2) ests.push({ s: median(roomEsts), note: `from ${roomEsts.length} room sizes on the drawing`, w: 2 })
  // room.area is m² at the current scale p.scale, so the pixel area is area / scale²
  const areaEsts: number[] = []
  const ts = p.walls.map((w) => w.t).sort((a, b) => a - b)
  const wallT = ts.length ? ts[ts.length >> 1] : 0
  const used = new Set<string>()
  for (const a of r.areas) {
    const room = roomAt(rooms, a)
    if (!room || used.has(room.id) || room.area <= 0) continue
    // two areas in one detected room: two rooms merged by an open doorway, so it tells us nothing
    if (r.areas.filter((o) => roomAt(rooms, o) === room).length > 1) continue
    used.add(room.id)
    // written areas run to the wall centres; the room found is the clear floor inside them,
    // so for a plain rectangular room add half a wall all round before comparing
    const bw = room.bbox.x1 - room.bbox.x0, bh = room.bbox.y1 - room.bbox.y0
    const pxArea = room.area / (p.scale * p.scale)
    if (pxArea < bw * bh * 0.85) continue
    areaEsts.push(Math.sqrt(a.m2 / ((bw + wallT) * (bh + wallT))))
  }
  if (areaEsts.length >= 2) ests.push({ s: median(areaEsts), note: `from ${areaEsts.length} room areas on the drawing`, w: 1 + Math.min(areaEsts.length, 6) / 6 })
  const ok = ests.filter((e) => isFinite(e.s) && e.s > guess * 0.35 && e.s < guess * 2.8)
  if (!ok.length) return null
  // each estimate's weight grows with the others that agree with it
  const support = (e: { s: number; w: number }) => e.w + ok.filter((o) => o !== e && Math.abs(o.s - e.s) / e.s < 0.06).reduce((t, o) => t + o.w, 0)
  ok.sort((a, b) => support(b) - support(a))
  const top = ok[0]
  const agree = ok.slice(1).filter((e) => Math.abs(e.s - top.s) / top.s < 0.06)
  if (agree.length) return { scale: top.s, note: `${top.note}, matches the ${agree[0].note.replace(/^from (the )?/, '')}` }
  return { scale: top.s, note: top.note }
}

/** Hairline walls that are mostly outside the building's outline: arrows, a street edge, a line into the title strip. */
export function dropOutsideHairlines<W extends Project['walls'][number]>(walls: W[]): W[] {
  const box = outerBox({ walls } as unknown as Project)
  if (!box || walls.length < 4) return walls
  const ts = walls.map((w) => w.t).sort((a, b) => a - b)
  const minT = ts[ts.length >> 1] * 0.55
  return walls.filter((w) => {
    if (w.t >= minT) return true
    let out = 0
    const n = 10
    for (let i = 0; i <= n; i++) {
      const x = w.a.x + ((w.b.x - w.a.x) * i) / n, y = w.a.y + ((w.b.y - w.a.y) * i) / n
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) out++
    }
    return out / (n + 1) < 0.5
  })
}

/** The building's outline in pixels: the box around the walls. */
export function buildingBox(p: { walls: Project['walls'] }): Box | null {
  return outerBox(p as Project)
}

function outerBox(p: Project) {
  if (!p.walls.length) return null
  // hairline walls (a stray line, a step edge) do not set the building's outline
  const ts = p.walls.map((w) => w.t).sort((a, b) => a - b)
  const minT = ts[ts.length >> 1] * 0.55
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const w of p.walls) {
    if (w.t < minT) continue
    const h = w.t / 2
    x0 = Math.min(x0, w.a.x - h, w.b.x - h)
    y0 = Math.min(y0, w.a.y - h, w.b.y - h)
    x1 = Math.max(x1, w.a.x + h, w.b.x + h)
    y1 = Math.max(y1, w.a.y + h, w.b.y + h)
  }
  return { x0, y0, x1, y1 }
}
