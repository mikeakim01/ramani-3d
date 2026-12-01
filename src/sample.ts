import type { RoomLabel, RoomType } from './types'
import { uid } from './types'

/**
 * A demo ground-floor plan, drawn like a CAD export: solid walls, door
 * swings, window symbols, room names, dimensions and a title block. The
 * detector reads it like any upload; only the scale and room names are
 * filled in for the demo.
 */
const PPM = 50 // pixels per metre
const OX = 110, OY = 120 // drawing origin (top-left of the building)

type O = { at: number; w: number; kind: 'door' | 'window' | 'gap'; flip?: boolean }
interface SW { a: [number, number]; b: [number, number]; t: number; o: O[] }

const EXT = 0.23, INT = 0.15
const WALLS: SW[] = [
  // exterior (clockwise from top-left)
  { a: [0, 0], b: [14, 0], t: EXT, o: [{ at: 2, w: 1.8, kind: 'window' }, { at: 5, w: 1.5, kind: 'window' }, { at: 11.2, w: 1.8, kind: 'window' }] },
  { a: [14, 0], b: [14, 10], t: EXT, o: [{ at: 2.1, w: 1.2, kind: 'window' }, { at: 5.3, w: 0.6, kind: 'window' }, { at: 8.2, w: 1.5, kind: 'window' }] },
  { a: [0, 10], b: [14, 10], t: EXT, o: [{ at: 1.9, w: 1.2, kind: 'window' }, { at: 5.4, w: 1.5, kind: 'window' }, { at: 7.7, w: 1.0, kind: 'door' }, { at: 11.2, w: 1.8, kind: 'window' }] },
  { a: [0, 0], b: [0, 10], t: EXT, o: [{ at: 2.8, w: 1.5, kind: 'window' }, { at: 7.8, w: 1.2, kind: 'window' }] },
  // interior
  { a: [7, 0], b: [7, 10], t: INT, o: [{ at: 3, w: 1.2, kind: 'gap' }, { at: 8, w: 0.9, kind: 'door', flip: true }] },
  { a: [8.4, 0], b: [8.4, 10], t: INT, o: [{ at: 2, w: 0.9, kind: 'door' }, { at: 5.3, w: 0.8, kind: 'door' }, { at: 8, w: 0.9, kind: 'door' }] },
  { a: [0, 5.5], b: [7, 5.5], t: INT, o: [{ at: 2, w: 0.9, kind: 'door' }, { at: 5.4, w: 2.0, kind: 'gap' }] },
  { a: [3.8, 5.5], b: [3.8, 10], t: INT, o: [{ at: 2.0, w: 1.0, kind: 'gap' }] },
  { a: [8.4, 4.2], b: [14, 4.2], t: INT, o: [] },
  { a: [8.4, 6.4], b: [14, 6.4], t: INT, o: [{ at: 4.1, w: 0.8, kind: 'door', flip: true }] },
  { a: [11, 4.2], b: [11, 6.4], t: INT, o: [] },
]

const LABELS: { name: string; type: RoomType; at: [number, number] }[] = [
  { name: 'Living room', type: 'living', at: [3.5, 2.6] },
  { name: 'Kitchen', type: 'kitchen', at: [1.9, 7.9] },
  { name: 'Dining', type: 'dining', at: [5.4, 7.9] },
  { name: 'Hall', type: 'corridor', at: [7.7, 4.6] },
  { name: 'Bedroom 1', type: 'bedroom', at: [11.2, 2.1] },
  { name: 'Bath', type: 'bath', at: [9.7, 5.3] },
  { name: 'Store', type: 'store', at: [12.5, 5.3] },
  { name: 'Bedroom 2', type: 'bedroom', at: [11.2, 8.4] },
]

const X = (m: number) => OX + m * PPM
const Y = (m: number) => OY + m * PPM

export function drawSamplePlan(): { canvas: HTMLCanvasElement; scale: number; labels: RoomLabel[] } {
  const W = Math.round(X(14) + 150), H = Math.round(Y(10) + 150)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, H)
  g.lineCap = 'butt'

  // --- walls: solid, with gaps at openings
  g.fillStyle = '#1a1a1a'
  for (const w of WALLS) {
    const horiz = w.a[1] === w.b[1]
    const L = horiz ? w.b[0] - w.a[0] : w.b[1] - w.a[1]
    const cuts = [...w.o].sort((p, q) => p.at - q.at).map((o) => [o.at - o.w / 2, o.at + o.w / 2])
    let s = -w.t / 2
    const pieces: [number, number][] = []
    for (const [c0, c1] of cuts) { pieces.push([s, c0]); s = c1 }
    pieces.push([s, L + w.t / 2])
    for (const [p0, p1] of pieces) {
      if (p1 <= p0) continue
      if (horiz) g.fillRect(X(w.a[0] + p0), Y(w.a[1] - w.t / 2), (p1 - p0) * PPM, w.t * PPM)
      else g.fillRect(X(w.a[0] - w.t / 2), Y(w.a[1] + p0), w.t * PPM, (p1 - p0) * PPM)
    }
  }

  // --- door swings and window symbols (thin lines)
  g.strokeStyle = '#1a1a1a'
  g.lineWidth = 1.2
  for (const w of WALLS) {
    const horiz = w.a[1] === w.b[1]
    for (const o of w.o) {
      const c0 = o.at - o.w / 2, c1 = o.at + o.w / 2
      if (o.kind === 'window') {
        for (const k of [-0.5, 0, 0.5]) {
          g.beginPath()
          if (horiz) { g.moveTo(X(w.a[0] + c0), Y(w.a[1] + k * w.t)); g.lineTo(X(w.a[0] + c1), Y(w.a[1] + k * w.t)) }
          else { g.moveTo(X(w.a[0] + k * w.t), Y(w.a[1] + c0)); g.lineTo(X(w.a[0] + k * w.t), Y(w.a[1] + c1)) }
          g.stroke()
        }
      } else if (o.kind === 'door') {
        // hinge at the low end, leaf swung 90° into the room (side picked by flip)
        const sgn = o.flip ? -1 : 1
        g.beginPath()
        if (horiz) {
          const hx = X(w.a[0] + c0), hy = Y(w.a[1])
          g.moveTo(hx, hy); g.lineTo(hx, hy - sgn * o.w * PPM)
          g.moveTo(hx + o.w * PPM, hy)
          g.arc(hx, hy, o.w * PPM, 0, -sgn * Math.PI / 2, sgn > 0)
        } else {
          const hx = X(w.a[0]), hy = Y(w.a[1] + c0)
          g.moveTo(hx, hy); g.lineTo(hx + sgn * o.w * PPM, hy)
          g.moveTo(hx, hy + o.w * PPM)
          g.arc(hx, hy, o.w * PPM, Math.PI / 2, sgn > 0 ? 0 : Math.PI, sgn < 0)
        }
        g.stroke()
      }
    }
  }

  // --- fixtures (thin lines, as a draughtsman would add)
  g.lineWidth = 1
  const box = (x: number, y: number, w: number, h: number) => g.strokeRect(X(x), Y(y), w * PPM, h * PPM)
  box(0.15, 9.15, 3.5, 0.7) // kitchen counter
  box(0.15, 6.5, 0.6, 2.6)
  box(9.6, 4.35, 1.3, 0.75) // bath tub-ish shower
  g.beginPath(); g.ellipse(X(8.9), Y(6.0), 0.2 * PPM, 0.28 * PPM, 0, 0, Math.PI * 2); g.stroke()
  box(11.8, 0.6, 1.6, 2.0) // bed 1
  box(11.8, 7.4, 1.6, 2.0) // bed 2

  // --- room names + areas
  g.fillStyle = '#1a1a1a'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const l of LABELS) {
    g.font = '600 15px Arial, Helvetica, sans-serif'
    g.fillText(l.name.toUpperCase(), X(l.at[0]), Y(l.at[1]) - 9)
  }

  // --- dimensions
  g.lineWidth = 1
  g.font = '13px Arial, Helvetica, sans-serif'
  const dimY = Y(0) - 55
  g.beginPath()
  g.moveTo(X(0), dimY); g.lineTo(X(14), dimY)
  for (const x of [0, 7, 8.4, 14]) { g.moveTo(X(x), dimY - 7); g.lineTo(X(x), dimY + 7); g.moveTo(X(x) - 5, dimY + 5); g.lineTo(X(x) + 5, dimY - 5) }
  g.stroke()
  g.fillText('7.00', X(3.5), dimY - 12)
  g.fillText('1.40', X(7.7), dimY - 12)
  g.fillText('5.60', X(11.2), dimY - 12)
  const dimY2 = Y(0) - 88
  g.beginPath(); g.moveTo(X(0), dimY2); g.lineTo(X(14), dimY2)
  for (const x of [0, 14]) { g.moveTo(X(x), dimY2 - 7); g.lineTo(X(x), dimY2 + 7); g.moveTo(X(x) - 5, dimY2 + 5); g.lineTo(X(x) + 5, dimY2 - 5) }
  g.stroke()
  g.font = '600 14px Arial, Helvetica, sans-serif'
  g.fillText('14.00 m', X(7), dimY2 - 12)
  const dimX = X(0) - 60
  g.beginPath(); g.moveTo(dimX, Y(0)); g.lineTo(dimX, Y(10))
  for (const y of [0, 10]) { g.moveTo(dimX - 7, Y(y)); g.lineTo(dimX + 7, Y(y)); g.moveTo(dimX - 5, Y(y) + 5); g.lineTo(dimX + 5, Y(y) - 5) }
  g.stroke()
  g.save(); g.translate(dimX - 14, Y(5)); g.rotate(-Math.PI / 2); g.fillText('10.00 m', 0, 0); g.restore()

  // --- title block + north arrow
  g.lineWidth = 1.2
  g.strokeRect(W - 300, H - 78, 280, 58)
  g.textAlign = 'left'
  g.font = '700 14px Arial, Helvetica, sans-serif'
  g.fillText('DEMO HOUSE — GROUND FLOOR', W - 288, H - 58)
  g.font = '12px Arial, Helvetica, sans-serif'
  g.fillText('PLAN  ·  SCALE 1:100  ·  DIMENSIONS IN METRES', W - 288, H - 36)
  g.beginPath(); g.moveTo(W - 60, 70); g.lineTo(W - 70, 100); g.lineTo(W - 60, 92); g.lineTo(W - 50, 100); g.closePath(); g.fill()
  g.font = '700 13px Arial'; g.textAlign = 'center'; g.fillText('N', W - 60, 56)

  const labels: RoomLabel[] = LABELS.map((l) => ({ id: uid('l'), name: l.name, type: l.type, p: { x: X(l.at[0]) - 30, y: Y(l.at[1]) + 16 } }))
  return { canvas: c, scale: 1 / PPM, labels }
}
