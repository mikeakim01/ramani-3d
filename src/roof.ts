import * as THREE from 'three'
import type { Level } from './model'
import type { Room } from './types'
import { len, wallBounds } from './geometry'

export type RoofStyle = 'none' | 'flat' | 'gable' | 'hip' | 'shed'
export const ROOF_STYLES: { id: RoofStyle; label: string }[] = [
  { id: 'none', label: 'No roof' },
  { id: 'flat', label: 'Flat' },
  { id: 'gable', label: 'Gable' },
  { id: 'hip', label: 'Hip' },
  { id: 'shed', label: 'Shed' },
]

interface Rect { x0: number; z0: number; x1: number; z1: number }

/**
 * The building's outline as a few rectangles (main block first, then wings), in metres
 * around the model centre. Built from rooms and walls on a 10 cm grid, then split greedily
 * into the largest rectangles.
 */
export function footprint(p: Level, rooms: Room[], X: (v: number) => number, Z: (v: number) => number): Rect[] {
  if (!p.walls.length) return []
  // plan units are metres: a 10 cm grid
  const cellPx = 0.1
  const { x0, y0, x1, y1 } = wallBounds(p.walls, true)!
  const W = Math.ceil((x1 - x0) / cellPx) + 1, H = Math.ceil((y1 - y0) / cellPx) + 1
  if (W * H > 4_000_000) return [{ x0: X(x0), z0: Z(y0), x1: X(x1), z1: Z(y1) }]
  const m = new Uint8Array(W * H)
  const mark = (px: number, py: number) => {
    const i = Math.floor((px - x0) / cellPx), j = Math.floor((py - y0) / cellPx)
    if (i >= 0 && j >= 0 && i < W && j < H) m[j * W + i] = 1
  }
  for (const r of rooms)
    for (const rc of r.rects)
      for (let py = rc.y; py <= rc.y + rc.h; py += cellPx * 0.9) for (let px = rc.x; px <= rc.x + rc.w; px += cellPx * 0.9) mark(px, py)
  for (const w of p.walls) {
    const L = len(w)
    if (L < 1) continue
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
    for (let d = -w.t / 2; d <= w.t / 2; d += cellPx * 0.9) for (let t = -w.t / 2; t <= L + w.t / 2; t += cellPx * 0.9) mark(w.a.x + ux * t - uy * d, w.a.y + uy * t + ux * d)
  }
  const total = m.reduce((a, v) => a + v, 0)
  const rects: Rect[] = []
  let covered = 0
  const minSide = Math.round(1.6 / 0.1)
  for (let k = 0; k < 6; k++) {
    const r = largestRect(m, W, H)
    if (!r || r.w < minSide || r.h < minSide) break
    if (rects.length && r.w * r.h < total * 0.025) break
    for (let j = r.j; j < r.j + r.h; j++) for (let i = r.i; i < r.i + r.w; i++) m[j * W + i] = 0
    covered += r.w * r.h
    rects.push({ x0: X(x0 + r.i * cellPx), z0: Z(y0 + r.j * cellPx), x1: X(x0 + (r.i + r.w) * cellPx), z1: Z(y0 + (r.j + r.h) * cellPx) })
    if (covered > total * 0.95) break
  }
  return rects
}

/** Largest all-ones rectangle (histogram method). */
function largestRect(m: Uint8Array, W: number, H: number) {
  const h = new Int32Array(W)
  let best: { i: number; j: number; w: number; h: number } | null = null
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) h[i] = m[j * W + i] ? h[i] + 1 : 0
    const st: number[] = []
    for (let i = 0; i <= W; i++) {
      const cur = i < W ? h[i] : 0
      while (st.length && h[st[st.length - 1]] >= cur) {
        const top = st.pop()!
        const hh = h[top]
        const left = st.length ? st[st.length - 1] + 1 : 0
        const ww = i - left
        if (hh && (!best || ww * hh > best.w * best.h)) best = { i: left, j: j - hh + 1, w: ww, h: hh }
      }
      st.push(i)
    }
  }
  return best
}

// ---------------------------------------------------------------------------

/** roof shape settings; pitch in degrees, overhang in metres past the wall faces */
export interface RoofOpts { pitch?: number; overhang?: number }
export const DEFAULT_PITCH = 25, DEFAULT_SHED_PITCH = 8, DEFAULT_OVERHANG = 0.45
export const roofPitch = (style: RoofStyle, o: RoofOpts = {}) => o.pitch ?? (style === 'shed' ? DEFAULT_SHED_PITCH : DEFAULT_PITCH)
export const roofOverhang = (o: RoofOpts = {}) => o.overhang ?? DEFAULT_OVERHANG

/** a flat face of the roof: corners in order (x, height, z), the roof covering or the walling under it */
export interface RoofFace { pts: [number, number, number][]; kind: 'roof' | 'gable' }
/** a box (a flat roof's slab and parapets): x, height, z ranges */
export interface RoofBox { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; kind: 'slab' | 'parapet' }

/**
 * The roof as geometry: flat faces for pitched roofs (covering and gable or shed infill walls),
 * boxes for a flat roof. `rects` are the footprint rectangles (x, z); `wallH` the wall top.
 * Both the 3D model and the drawings (elevations, sections, roof plan) are made from this.
 */
export function roofGeometry(rects: Rect[], style: RoofStyle, wallH: number, o: RoofOpts = {}): { faces: RoofFace[]; boxes: RoofBox[] } {
  const faces: RoofFace[] = [], boxes: RoofBox[] = []
  if (style === 'none' || !rects.length) return { faces, boxes }
  const OH = roofOverhang(o)
  const tan = Math.tan((roofPitch(style, o) * Math.PI) / 180)
  const y0 = wallH
  const add = (kind: RoofFace['kind'], ...pts: number[][]) => faces.push({ kind, pts: pts as [number, number, number][] })

  rects.forEach((r, idx) => {
    const ex0 = r.x0 - OH, ex1 = r.x1 + OH, ez0 = r.z0 - OH, ez1 = r.z1 + OH
    const lx = ex1 - ex0, lz = ez1 - ez0
    const alongX = lx >= lz // ridge runs along the long side
    const span = alongX ? lz : lx
    const lift = idx * 0.002 // keep coplanar wing faces from flickering
    if (style === 'flat') {
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2
      const wx = r.x1 - r.x0 + 0.3, wz = r.z1 - r.z0 + 0.3
      boxes.push({ x0: cx - wx / 2, x1: cx + wx / 2, y0: y0 + lift, y1: y0 + 0.22 + lift, z0: cz - wz / 2, z1: cz + wz / 2, kind: 'slab' })
      const pt = 0.14, ph = 0.45, b0 = y0 + 0.22, b1 = b0 + ph
      boxes.push({ x0: cx - wx / 2, x1: cx + wx / 2, y0: b0, y1: b1, z0: cz - wz / 2, z1: cz - wz / 2 + pt, kind: 'parapet' })
      boxes.push({ x0: cx - wx / 2, x1: cx + wx / 2, y0: b0, y1: b1, z0: cz + wz / 2 - pt, z1: cz + wz / 2, kind: 'parapet' })
      boxes.push({ x0: cx - wx / 2, x1: cx - wx / 2 + pt, y0: b0, y1: b1, z0: cz - wz / 2, z1: cz + wz / 2, kind: 'parapet' })
      boxes.push({ x0: cx + wx / 2 - pt, x1: cx + wx / 2, y0: b0, y1: b1, z0: cz - wz / 2, z1: cz + wz / 2, kind: 'parapet' })
      return
    }
    // local helper: (u along ridge, v across, y) → world
    const P = (u: number, v: number, y: number) => (alongX ? [ex0 + u, y, ez0 + v] : [ex0 + v, y, ez0 + u])
    const L = alongX ? lx : lz
    // eaves sit at wall-top height, so the roof clears the walls everywhere inside the overhang
    const yE = y0 + 0.03 + lift
    if (style === 'shed') {
      const rise = span * tan
      add('roof', P(0, 0, yE + rise), P(L, 0, yE + rise), P(L, span, yE), P(0, span, yE))
      // infill between wall top and the sloping roof at the ends and the high side
      const iy = y0
      const inset = OH
      const hiAt = (v: number) => yE + rise * (1 - v / span)
      add('gable', P(inset, inset, iy), P(inset, inset, hiAt(inset)), P(inset, span - inset, hiAt(span - inset)), P(inset, span - inset, iy))
      add('gable', P(L - inset, inset, iy), P(L - inset, span - inset, iy), P(L - inset, span - inset, hiAt(span - inset)), P(L - inset, inset, hiAt(inset)))
      add('gable', P(inset, inset, iy), P(L - inset, inset, iy), P(L - inset, inset, hiAt(inset)), P(inset, inset, hiAt(inset)))
      return
    }
    const h = (span / 2) * tan
    const yR = yE + h
    if (style === 'gable') {
      add('roof', P(0, 0, yE), P(L, 0, yE), P(L, span / 2, yR), P(0, span / 2, yR))
      add('roof', P(0, span, yE), P(0, span / 2, yR), P(L, span / 2, yR), P(L, span, yE))
      // gable end walls, set back to the wall line
      const ins = OH, ySet = y0
      const yAt = (v: number) => yE + (h * Math.min(v, span - v)) / (span / 2)
      for (const u of [ins, L - ins]) add('gable', P(u, ins, ySet), P(u, ins, yAt(ins)), P(u, span / 2, yR), P(u, span - ins, yAt(span - ins)), P(u, span - ins, ySet))
      return
    }
    // hip
    const r0 = Math.min(span / 2, L / 2)
    add('roof', P(0, 0, yE), P(L, 0, yE), P(L - r0, span / 2, yR), P(r0, span / 2, yR))
    add('roof', P(L, span, yE), P(0, span, yE), P(r0, span / 2, yR), P(L - r0, span / 2, yR))
    add('roof', P(0, span, yE), P(0, 0, yE), P(r0, span / 2, yR))
    add('roof', P(L, 0, yE), P(L, span, yE), P(L - r0, span / 2, yR))
  })
  return { faces, boxes }
}

export function buildRoof(rects: Rect[], style: RoofStyle, wallH: number, mats: { roof: THREE.Material; wall: THREE.Material; fascia: THREE.Material }, o: RoofOpts = {}): THREE.Group {
  const g = new THREE.Group()
  if (style === 'none' || !rects.length) return g
  const { faces, boxes } = roofGeometry(rects, style, wallH, o)
  for (const b of boxes) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), b.kind === 'slab' ? mats.wall : mats.fascia)
    m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)
    m.castShadow = true
    m.receiveShadow = b.kind === 'slab'
    g.add(m)
  }
  // faces are convex: fan them into triangles
  const tris: number[] = []
  const gables: number[] = []
  for (const f of faces) {
    const out = f.kind === 'roof' ? tris : gables
    for (let i = 1; i + 1 < f.pts.length; i++) out.push(...f.pts[0], ...f.pts[i], ...f.pts[i + 1])
  }

  if (tris.length) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3))
    geo.computeVertexNormals()
    // corrugated sheets run down the slope: UVs from world position
    const pos = geo.attributes.position as THREE.BufferAttribute
    const uv = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) { uv[i * 2] = (pos.getX(i) + pos.getZ(i)) / 0.76; uv[i * 2 + 1] = pos.getY(i) }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    const mesh = new THREE.Mesh(geo, mats.roof)
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
  }
  if (gables.length) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(gables, 3))
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, mats.wall)
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
  }
  return g
}
