/**
 * The environment around the building: terrain, ground, grass, plants, people, outdoor
 * objects, roads and boundaries, and up to three neighbouring houses.
 *
 * Stored in `project.environment`, apart from the building's levels, so nothing here can
 * change the architectural model. Positions are in the same plan metres as the building
 * (x to the right, y down the page); heights are metres above the building's ground floor.
 * Pure data and maths only — no three.js — so it is unit-tested directly.
 */
import type { RoofStyle } from '../roof'
import { NEIGHBOUR_DEFAULTS } from './catalog'

export type TimeOfDay = 'morning' | 'midday' | 'afternoon' | 'sunset' | 'night'
export type Quality = 'low' | 'medium' | 'high'
export type Slot = 'left' | 'right' | 'behind'
export type LineKind = 'road' | 'driveway' | 'path' | 'wall' | 'fence' | 'hedge'
export type EnvCategory = 'person' | 'tree' | 'plant' | 'outdoor' | 'light' | 'furniture'

export const TIMES: { id: TimeOfDay; label: string }[] = [
  { id: 'morning', label: 'Morning' },
  { id: 'midday', label: 'Midday' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'night', label: 'Night' },
]
export const QUALITIES: { id: Quality; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
]
export const SLOTS: { id: Slot; label: string }[] = [
  { id: 'left', label: 'Left of the house' },
  { id: 'right', label: 'Right of the house' },
  { id: 'behind', label: 'Behind the house' },
]
/** the brief's hard limit; the main building never counts */
export const MAX_NEIGHBOURS = 3

/** a placed asset: a person, tree, plant, bench, light… */
export interface EnvObject {
  id: string
  /** catalogue id, e.g. 'tree.palm' */
  asset: string
  category: EnvCategory
  name: string
  /** plan position, m */
  x: number
  y: number
  /** height above the ground under it, m (0 = standing on it) */
  lift: number
  /** about the vertical, radians */
  rot: number
  /** per-axis scale (people keep it uniform) */
  scale: [number, number, number]
  /** material/colour override (catalogue material id or #rrggbb), null = asset default */
  material: string | null
  visible: boolean
  locked?: boolean
  /** people: animation clip and speed */
  anim?: { clip: string; speed: number }
  /** people: body and clothing choices */
  look?: Record<string, string | number>
}

/** something drawn point to point: roads, drives, paths, walls, fences, hedges */
export interface EnvLine {
  id: string
  kind: LineKind
  name: string
  points: { x: number; y: number }[]
  /** m: carriageway / path width, or wall thickness */
  width: number
  /** m: walls, fences, hedges */
  height: number
  material: string
  visible: boolean
  locked?: boolean
}

/** an area filled with one plant at a spacing (instanced) */
export interface PlantingZone {
  id: string
  name: string
  /** rectangle in plan m */
  x: number
  y: number
  w: number
  h: number
  rot: number
  asset: string
  spacing: number
  visible: boolean
  locked?: boolean
}

export interface Neighbour {
  id: string
  slot: Slot
  style: string
  roof: RoofStyle
  colour: string
  roofColour: string
  /** clear gap between the main plot and this house's plot, m */
  distance: number
  /** slide along the slot (m), rotation (rad), size factor */
  shift: number
  rot: number
  scale: number
  visible: boolean
}

export interface Terrain {
  /** square plot of terrain, centred on (cx, cy), m */
  cx: number
  cy: number
  size: number
  /** height grid: n × n samples, `cell` m apart; base64 Float32 */
  n: number
  cell: number
  heights: string
  /** ground paint: m × m cells of `paintCell` m; base64 Uint8 of ground ids (0 = base) */
  m: number
  paintCell: number
  paint: string
  /** ground everywhere not painted */
  base: string
  shape: 'flat' | 'slope' | 'raised' | 'custom'
  /** slope: fall in % and the downhill direction (radians, plan) */
  slopePct: number
  slopeDir: number
  /** raised: height of the house platform above the surroundings, m */
  raise: number
  grid: boolean
  visible: boolean
}

export interface EnvSettings {
  /** show the environment (the comparison toggle) */
  visible: boolean
  preset: string | null
  time: TimeOfDay
  quality: Quality
  /** weaker computers: turn these off */
  animatePeople: boolean
  denseGrass: boolean
  sky: boolean
  /** the main plot, plan m: neighbours sit outside it */
  plot: { x0: number; y0: number; x1: number; y1: number }
  /** which plan direction is the street side (unit vector, plan) */
  front: { x: number; y: number }
}

export interface Environment {
  version: 1
  settings: EnvSettings
  terrain: Terrain
  objects: EnvObject[]
  lines: EnvLine[]
  zones: PlantingZone[]
  neighbours: Neighbour[]
}

export interface Rect { x0: number; y0: number; x1: number; y1: number }

let idn = 0
export const envId = (p: string) => `${p}${Date.now().toString(36)}${(idn++).toString(36)}`

// ------------------------------------------------------------------ grids

export function encodeF32(a: Float32Array): string {
  return bytesToB64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
}
export function decodeF32(s: string, n: number): Float32Array {
  const b = b64ToBytes(s)
  if (b.length !== n * 4) return new Float32Array(n)
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}
export function encodeU8(a: Uint8Array): string { return bytesToB64(a) }
export function decodeU8(s: string, n: number): Uint8Array {
  const b = b64ToBytes(s)
  return b.length === n ? b : new Uint8Array(n)
}
function bytesToB64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
function b64ToBytes(s: string): Uint8Array {
  try {
    const bin = atob(s)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch { return new Uint8Array(0) }
}

// ------------------------------------------------------------------ create

/**
 * A fresh environment for a building whose walls span `b` (plan m): a flat lawn plot
 * around it, street side toward `front`, nothing placed yet.
 */
export function emptyEnvironment(b: Rect | null, front = { x: 0, y: 1 }): Environment {
  const bb = b ?? { x0: -5, y0: -5, x1: 5, y1: 5 }
  const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2
  const ext = Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0)
  // room for the plot, three neighbours and a street: ~3.4× the house, at least 70 m
  const size = Math.ceil(Math.max(70, ext * 3.4 + 40) / 2) * 2
  const cell = size <= 100 ? 1 : 2
  const n = Math.round(size / cell) + 1
  const paintCell = 0.5
  const m = Math.round(size / paintCell)
  const pad = Math.max(4, ext * 0.35)
  return {
    version: 1,
    settings: {
      visible: true,
      preset: null,
      time: 'afternoon',
      quality: 'medium',
      animatePeople: true,
      denseGrass: true,
      sky: true,
      plot: { x0: bb.x0 - pad, y0: bb.y0 - pad, x1: bb.x1 + pad, y1: bb.y1 + pad },
      front: norm(front),
    },
    terrain: {
      cx, cy, size, n, cell,
      heights: encodeF32(new Float32Array(n * n)),
      m, paintCell,
      paint: encodeU8(new Uint8Array(m * m)),
      base: 'grass.short',
      shape: 'flat',
      slopePct: 4,
      slopeDir: Math.atan2(front.y, front.x),
      raise: 0.6,
      grid: false,
      visible: true,
    },
    objects: [],
    lines: [],
    zones: [],
    neighbours: [],
  }
}

const norm = (v: { x: number; y: number }) => {
  const L = Math.hypot(v.x, v.y) || 1
  return { x: v.x / L, y: v.y / L }
}

/** Fill in anything a stored environment lacks, and enforce the limits. */
export function normaliseEnv(raw: unknown, b: Rect | null): Environment | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const e = raw as Partial<Environment>
  const base = emptyEnvironment(b, e.settings?.front)
  const t = { ...base.terrain, ...e.terrain }
  // a grid that doesn't match its size is replaced, not misread
  if (decodeF32(t.heights, t.n * t.n).length !== t.n * t.n) t.heights = base.terrain.heights
  const seen = new Set<Slot>()
  const neighbours = (Array.isArray(e.neighbours) ? e.neighbours : [])
    .filter((n) => n && SLOTS.some((s) => s.id === n.slot) && !seen.has(n.slot) && seen.add(n.slot))
    .slice(0, MAX_NEIGHBOURS)
  return {
    version: 1,
    settings: { ...base.settings, ...e.settings, plot: { ...base.settings.plot, ...e.settings?.plot } },
    terrain: t,
    objects: (Array.isArray(e.objects) ? e.objects : []).map((o): EnvObject => {
      const d: Partial<EnvObject> = o
      return { ...o, lift: d.lift ?? 0, rot: d.rot ?? 0, scale: d.scale ?? [1, 1, 1], material: d.material ?? null, visible: d.visible ?? true }
    }),
    lines: Array.isArray(e.lines) ? e.lines.filter((l) => Array.isArray(l?.points) && l.points.length >= 2) : [],
    zones: Array.isArray(e.zones) ? e.zones : [],
    neighbours,
  }
}

// ------------------------------------------------------------------ terrain

/** ground height at plan (x, y): bilinear over the grid, 0 outside it */
export function heightAt(t: Terrain, x: number, y: number, h = decodeF32(t.heights, t.n * t.n)): number {
  const gx = (x - (t.cx - t.size / 2)) / t.cell, gy = (y - (t.cy - t.size / 2)) / t.cell
  if (gx < 0 || gy < 0 || gx > t.n - 1 || gy > t.n - 1) return edgeHeight(t, h)
  const i = Math.min(t.n - 2, Math.floor(gx)), j = Math.min(t.n - 2, Math.floor(gy))
  const fx = gx - i, fy = gy - j
  const a = h[j * t.n + i], b = h[j * t.n + i + 1], c = h[(j + 1) * t.n + i], d = h[(j + 1) * t.n + i + 1]
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}
const edgeHeight = (t: Terrain, h: Float32Array) => (h.length ? h[0] : 0)

/** grid sample (i, j) → plan position */
export const sampleXY = (t: Terrain, i: number, j: number) => ({ x: t.cx - t.size / 2 + i * t.cell, y: t.cy - t.size / 2 + j * t.cell })

/**
 * Distance from p to the protected rectangle (the building plus a margin); 0 inside.
 * The ground there is always held at 0 so the building never moves or sinks.
 */
const outside = (r: Rect, x: number, y: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1))

/** blend a height toward 0 near the building: flat pad, then a 3 m ramp */
const protect = (r: Rect | null, x: number, y: number, hgt: number) => {
  if (!r) return hgt
  const d = outside(r, x, y)
  if (d <= 0) return 0
  const k = Math.min(1, d / 3)
  return hgt * k * k * (3 - 2 * k)
}

/** Rebuild the heights for the terrain's shape. `keep` is the building (+margin), held at 0. */
export function shapeTerrain(t: Terrain, keep: Rect | null): Terrain {
  const h = new Float32Array(t.n * t.n)
  const dx = Math.cos(t.slopeDir), dy = Math.sin(t.slopeDir)
  for (let j = 0; j < t.n; j++)
    for (let i = 0; i < t.n; i++) {
      const p = sampleXY(t, i, j)
      let v = 0
      if (t.shape === 'slope') {
        // falls toward slopeDir, measured from the building's centre line
        v = -((p.x - t.cx) * dx + (p.y - t.cy) * dy) * (t.slopePct / 100)
      } else if (t.shape === 'raised') {
        // the house sits on a platform `raise` above the surroundings
        v = -t.raise
      }
      h[j * t.n + i] = protect(keep, p.x, p.y, v)
    }
  return { ...t, heights: encodeF32(h) }
}

export type SculptMode = 'raise' | 'lower' | 'smooth' | 'flatten'

/** One brush dab at (x, y). Heights inside `keep` stay at 0. */
export function sculpt(t: Terrain, keep: Rect | null, x: number, y: number, radius: number, strength: number, mode: SculptMode): Terrain {
  const h = decodeF32(t.heights, t.n * t.n)
  const src = h.slice()
  const r = Math.max(t.cell, radius)
  const i0 = Math.max(0, Math.floor((x - r - (t.cx - t.size / 2)) / t.cell)), i1 = Math.min(t.n - 1, Math.ceil((x + r - (t.cx - t.size / 2)) / t.cell))
  const j0 = Math.max(0, Math.floor((y - r - (t.cy - t.size / 2)) / t.cell)), j1 = Math.min(t.n - 1, Math.ceil((y + r - (t.cy - t.size / 2)) / t.cell))
  const target = heightAt(t, x, y, src)
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const p = sampleXY(t, i, j)
      const d = Math.hypot(p.x - x, p.y - y)
      if (d > r) continue
      const f = (1 - d / r) ** 2 * strength
      const k = j * t.n + i
      let v = src[k]
      if (mode === 'raise') v += f
      else if (mode === 'lower') v -= f
      else if (mode === 'flatten') v += (target - v) * Math.min(1, f)
      else {
        let s = 0, c = 0
        for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const ii = i + di, jj = j + dj
          if (ii < 0 || jj < 0 || ii >= t.n || jj >= t.n) continue
          s += src[jj * t.n + ii]; c++
        }
        v += (s / c - v) * Math.min(1, f)
      }
      h[k] = Math.max(-20, Math.min(20, protect(keep, p.x, p.y, v)))
    }
  return { ...t, heights: encodeF32(h), shape: 'custom' }
}

/** Paint ground id `id` (0 = base) in a disc. */
export function paintGround(t: Terrain, x: number, y: number, radius: number, id: number): Terrain {
  const g = decodeU8(t.paint, t.m * t.m)
  const ox = t.cx - t.size / 2, oy = t.cy - t.size / 2
  const r = Math.max(t.paintCell / 2, radius)
  const i0 = Math.max(0, Math.floor((x - r - ox) / t.paintCell)), i1 = Math.min(t.m - 1, Math.floor((x + r - ox) / t.paintCell))
  const j0 = Math.max(0, Math.floor((y - r - oy) / t.paintCell)), j1 = Math.min(t.m - 1, Math.floor((y + r - oy) / t.paintCell))
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const px = ox + (i + 0.5) * t.paintCell, py = oy + (j + 0.5) * t.paintCell
      if (Math.hypot(px - x, py - y) <= r) g[j * t.m + i] = id
    }
  return { ...t, paint: encodeU8(g) }
}

/** Paint a rectangle (plan m) with ground id `id`. */
export function paintRect(t: Terrain, r: Rect, id: number): Terrain {
  const g = decodeU8(t.paint, t.m * t.m)
  const ox = t.cx - t.size / 2, oy = t.cy - t.size / 2
  for (let j = 0; j < t.m; j++)
    for (let i = 0; i < t.m; i++) {
      const px = ox + (i + 0.5) * t.paintCell, py = oy + (j + 0.5) * t.paintCell
      if (px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1) g[j * t.m + i] = id
    }
  return { ...t, paint: encodeU8(g) }
}

// ------------------------------------------------------------------ neighbours

/** default house size by style, m (w across the street, d deep) */
export const NEIGHBOUR_SIZE: Record<string, { w: number; d: number; storeys: number }> = {
  modern: { w: 12, d: 10, storeys: 2 },
  traditional: { w: 11, d: 9, storeys: 1 },
  bungalow: { w: 13, d: 8, storeys: 1 },
  villa: { w: 15, d: 12, storeys: 2 },
}

/**
 * Where a neighbour stands: its plot and its house rectangle (plan m, unrotated), plus the
 * house centre. Plots sit beside or behind the main plot, `distance` m clear of it, so a
 * neighbour can never be placed on the main building by default.
 */
export function neighbourPlace(s: EnvSettings, n: Neighbour) {
  const P = s.plot
  const f = s.front
  // plan axes: "across" runs along the street, "back" points away from it
  const across = { x: -f.y, y: f.x }
  const back = { x: -f.x, y: -f.y }
  const size = NEIGHBOUR_SIZE[n.style] ?? NEIGHBOUR_SIZE.modern
  const w = size.w * n.scale, d = size.d * n.scale
  const pc = { x: (P.x0 + P.x1) / 2, y: (P.y0 + P.y1) / 2 }
  // the main plot's half-extents along those axes
  const hx = Math.abs(across.x) * (P.x1 - P.x0) / 2 + Math.abs(across.y) * (P.y1 - P.y0) / 2
  const hy = Math.abs(back.x) * (P.x1 - P.x0) / 2 + Math.abs(back.y) * (P.y1 - P.y0) / 2
  const plotW = w + 8, plotD = d + 8
  let a = 0, b = 0
  if (n.slot === 'left') { a = -(hx + n.distance + plotW / 2); b = n.shift }
  else if (n.slot === 'right') { a = hx + n.distance + plotW / 2; b = n.shift }
  else { a = n.shift; b = hy + n.distance + plotD / 2 }
  const c = { x: pc.x + across.x * a + back.x * b, y: pc.y + across.y * a + back.y * b }
  const ax = Math.abs(across.x) > 0.5
  const half = (u: number, v: number) => (ax ? { hw: u / 2, hd: v / 2 } : { hw: v / 2, hd: u / 2 })
  const ph = half(plotW, plotD), hh = half(w, d)
  return {
    centre: c,
    plot: { x0: c.x - ph.hw, y0: c.y - ph.hd, x1: c.x + ph.hw, y1: c.y + ph.hd },
    house: { x0: c.x - hh.hw, y0: c.y - hh.hd, x1: c.x + hh.hw, y1: c.y + hh.hd },
    w, d, storeys: size.storeys,
    /** the facade faces the street */
    facing: Math.atan2(f.y, f.x),
  }
}

export interface AddResult { ok: boolean; reason?: string; neighbour?: Neighbour }

/** Add a neighbour in the first free slot (or `slot`); refuses a 4th. */
export function addNeighbour(env: Environment, style = 'modern', slot?: Slot): AddResult {
  if (env.neighbours.length >= MAX_NEIGHBOURS) return { ok: false, reason: `There can be at most ${MAX_NEIGHBOURS} neighbouring houses.` }
  const free = SLOTS.map((s) => s.id).filter((s) => !env.neighbours.some((n) => n.slot === s))
  const at = slot ?? free[0]
  if (!at || !free.includes(at)) return { ok: false, reason: 'That side already has a neighbouring house.' }
  const d = NEIGHBOUR_DEFAULTS[style] ?? NEIGHBOUR_DEFAULTS.modern
  const n: Neighbour = {
    id: envId('nb'), slot: at, style, roof: d.roof, colour: d.colour, roofColour: d.roofColour,
    distance: 4, shift: 0, rot: 0, scale: 0.85, visible: true,
  }
  env.neighbours.push(n)
  return { ok: true, neighbour: n }
}

const overlap = (a: Rect, b: Rect, gap = 0) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap

/**
 * Overlap warnings: neighbours against the main building, its plot and each other, and
 * placed objects against the building.
 */
export function collisions(env: Environment, building: Rect | null): string[] {
  const out: string[] = []
  const places = env.neighbours.filter((n) => n.visible).map((n) => ({ n, p: neighbourPlace(env.settings, n) }))
  const label = (n: Neighbour) => SLOTS.find((s) => s.id === n.slot)!.label.replace(' of the house', '').replace('Behind the house', 'Behind').toLowerCase()
  for (const { n, p } of places) {
    if (building && overlap(p.house, building)) out.push(`The ${label(n)} neighbour overlaps the main building.`)
    else if (overlap(p.house, env.settings.plot)) out.push(`The ${label(n)} neighbour is inside the main plot.`)
  }
  for (let i = 0; i < places.length; i++)
    for (let k = i + 1; k < places.length; k++)
      if (overlap(places[i].p.house, places[k].p.house, 0.5)) out.push(`The ${label(places[i].n)} and ${label(places[k].n)} neighbours overlap.`)
  if (building)
    for (const o of env.objects)
      if (o.visible && o.category === 'tree' && o.x > building.x0 + 0.3 && o.x < building.x1 - 0.3 && o.y > building.y0 + 0.3 && o.y < building.y1 - 0.3)
        out.push(`${o.name} stands inside the building.`)
  return out
}
