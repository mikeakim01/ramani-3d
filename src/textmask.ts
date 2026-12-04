import type { TextBox } from './ocr'
import type { Wall } from './types'

/**
 * Lettering on a drawing (a title in heavy type, a drawing number, a note
 * written across a rule line) can thicken into "walls" with "doors" between
 * the letters. Painting the text white before the walls are read stops that.
 */

export interface Rect { x0: number; y0: number; x1: number; y1: number }

const crosses = (w: Wall, r: Rect) => {
  // a wall that runs through the box and well past it on both sides is a real wall the text sits on
  const h = Math.abs(w.b.x - w.a.x) >= Math.abs(w.b.y - w.a.y)
  const bw = r.x1 - r.x0, bh = r.y1 - r.y0
  if (h) {
    const y = (w.a.y + w.b.y) / 2
    if (y < r.y0 - w.t / 2 || y > r.y1 + w.t / 2) return false
    const s0 = Math.min(w.a.x, w.b.x), s1 = Math.max(w.a.x, w.b.x)
    return s0 < r.x0 - bw * 0.5 && s1 > r.x1 + bw * 0.5
  }
  const x = (w.a.x + w.b.x) / 2
  if (x < r.x0 - w.t / 2 || x > r.x1 + w.t / 2) return false
  const s0 = Math.min(w.a.y, w.b.y), s1 = Math.max(w.a.y, w.b.y)
  return s0 < r.y0 - bh * 0.5 && s1 > r.y1 + bh * 0.5
}

/** The text boxes worth painting out: real words or figures, not ones a long wall runs straight through. */
export function maskBoxes(texts: TextBox[], walls: Wall[]): Rect[] {
  return texts
    .filter((t) => /[A-Za-z0-9]{2}/.test(t.text) && t.x1 > t.x0 && t.y1 > t.y0)
    .map((t) => { const p = Math.max(1, (t.y1 - t.y0) * 0.12); return { x0: t.x0 - p, y0: t.y0 - p, x1: t.x1 + p, y1: t.y1 + p } })
    .filter((r) => !walls.some((w) => crosses(w, r)))
}

/** Does any wall found so far touch one of these boxes? Then reading again without the text is worth it. */
export function wallsTouchText(walls: Wall[], boxes: Rect[]): boolean {
  return walls.some((w) => {
    const h = w.t / 2
    const x0 = Math.min(w.a.x, w.b.x) - h, x1 = Math.max(w.a.x, w.b.x) + h
    const y0 = Math.min(w.a.y, w.b.y) - h, y1 = Math.max(w.a.y, w.b.y) + h
    return boxes.some((r) => x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0)
  })
}

/** A copy of the drawing with the boxes painted paper-white. */
export function maskText(src: HTMLCanvasElement | HTMLImageElement, boxes: Rect[]): HTMLCanvasElement {
  const w = 'naturalWidth' in src ? src.naturalWidth : src.width
  const h = 'naturalHeight' in src ? src.naturalHeight : src.height
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.drawImage(src, 0, 0)
  g.fillStyle = '#fff'
  for (const r of boxes) g.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0)
  return c
}
