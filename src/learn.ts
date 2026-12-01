import { detectWalls, type DetectResult } from './detect'
import { findRooms, planOfPx, roomCoverage } from './rooms'
import type { Project, Wall } from './types'
import { DEFAULTS } from './types'

export interface Learned {
  walls: Wall[]
  sensitivity: number
  style: DetectResult['style']
  tried: number
  rooms: number
  coverage: number
  /** metres per pixel guessed from wall thickness (typical walls ≈ 20 cm) */
  scaleGuess: number
  ms: number
  /** every reading tried, for re-scoring once more is known (labels) */
  variants: { sensitivity: number; walls: Wall[] }[]
}

/**
 * "Learn" a drawing: read it at several sensitivities, rebuild the rooms
 * from each reading, and keep the reading that closes the most of the plan
 * into rooms. Clean CAD exports agree at every setting; scans and photos
 * usually need a stricter or looser filter, and this finds it.
 */
export function learnPlan(src: HTMLCanvasElement | HTMLImageElement, base: Project): Learned {
  const t0 = performance.now()
  const tries = [0.75, 0.9, 1, 1.15, 1.3]
  let best: (Learned & { score: number }) | null = null
  const variants: Learned['variants'] = []
  for (const s of tries) {
    const r = detectWalls(src, { sensitivity: s, style: 'auto' })
    variants.push({ sensitivity: s, walls: r.walls })
    const ts = r.walls.map((w) => w.t).sort((a, b) => a - b)
    const med = ts.length ? ts[Math.floor(ts.length / 2)] : 10
    const scaleGuess = Math.min(0.2, Math.max(0.002, DEFAULTS.wallT / med))
    const trial: Project = { ...base, walls: r.walls, scale: base.scaleNote.startsWith('From') ? base.scale : scaleGuess }
    const rooms = findRooms(planOfPx(trial))
    const coverage = roomCoverage(planOfPx(trial), rooms)
    const noise = r.walls.length > 250 ? 4 : 0
    const score = coverage * 10 + Math.min(rooms.length, 16) * 0.35 + (s === 1 ? 0.05 : 0) - noise
    if (!best || score > best.score) best = { walls: r.walls, sensitivity: s, style: r.style, tried: tries.length, rooms: rooms.length, coverage, scaleGuess, ms: 0, score, variants }
  }
  const out = best!
  out.ms = Math.round(performance.now() - t0)
  return out
}
