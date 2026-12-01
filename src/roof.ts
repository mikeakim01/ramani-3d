import * as THREE from 'three'
import type { Level } from './model'
import type { Room } from './types'
import { len } from './types'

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
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
  for (const w of p.walls) for (const q of [w.a, w.b]) { x0 = Math.min(x0, q.x - w.t); y0 = Math.min(y0, q.y - w.t); x1 = Math.max(x1, q.x + w.t); y1 = Math.max(y1, q.y + w.t) }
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

export function buildRoof(rects: Rect[], style: RoofStyle, wallH: number, mats: { roof: THREE.Material; wall: THREE.Material; fascia: THREE.Material }): THREE.Group {
  const g = new THREE.Group()
  if (style === 'none' || !rects.length) return g
  const OH = 0.45 // overhang
  const tris: number[] = []
  const gables: number[] = []
  const quad = (a: number[], b: number[], c: number[], d: number[], out = tris) => out.push(...a, ...b, ...c, ...a, ...c, ...d)
  const tri = (a: number[], b: number[], c: number[], out = tris) => out.push(...a, ...b, ...c)
  const y0 = wallH

  rects.forEach((r, idx) => {
    const ex0 = r.x0 - OH, ex1 = r.x1 + OH, ez0 = r.z0 - OH, ez1 = r.z1 + OH
    const lx = ex1 - ex0, lz = ez1 - ez0
    const alongX = lx >= lz // ridge runs along the long side
    const span = alongX ? lz : lx
    const lift = idx * 0.002 // keep coplanar wing faces from flickering
    if (style === 'flat') {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0 + 0.3, 0.22, r.z1 - r.z0 + 0.3), mats.wall)
      slab.position.set((r.x0 + r.x1) / 2, y0 + 0.11 + lift, (r.z0 + r.z1) / 2)
      slab.castShadow = slab.receiveShadow = true
      g.add(slab)
      // parapet
      const pt = 0.14, ph = 0.45
      const add = (sx: number, sz: number, x: number, z: number) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(sx, ph, sz), mats.fascia)
        b.position.set(x, y0 + 0.22 + ph / 2, z)
        b.castShadow = true
        g.add(b)
      }
      const wx = r.x1 - r.x0 + 0.3, wz = r.z1 - r.z0 + 0.3, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2
      add(wx, pt, cx, cz - wz / 2 + pt / 2)
      add(wx, pt, cx, cz + wz / 2 - pt / 2)
      add(pt, wz, cx - wx / 2 + pt / 2, cz)
      add(pt, wz, cx + wx / 2 - pt / 2, cz)
      return
    }
    // local helper: (u along ridge, v across, y) → world
    const P = (u: number, v: number, y: number) => (alongX ? [ex0 + u, y, ez0 + v] : [ex0 + v, y, ez0 + u])
    const L = alongX ? lx : lz
    // eaves sit at wall-top height, so the roof clears the walls everywhere inside the overhang
    const yE = y0 + 0.03 + lift
    if (style === 'shed') {
      const rise = span * Math.tan((8 * Math.PI) / 180)
      quad(P(0, 0, yE + rise), P(L, 0, yE + rise), P(L, span, yE), P(0, span, yE))
      // infill between wall top and the sloping roof at the ends and the high side
      const iy = y0
      const inset = OH
      const hiAt = (v: number) => yE + rise * (1 - v / span)
      tri(P(inset, inset, iy), P(inset, inset, hiAt(inset)), P(inset, span - inset, hiAt(span - inset)), gables)
      tri(P(inset, inset, iy), P(inset, span - inset, hiAt(span - inset)), P(inset, span - inset, iy), gables)
      tri(P(L - inset, inset, iy), P(L - inset, span - inset, hiAt(span - inset)), P(L - inset, inset, hiAt(inset)), gables)
      tri(P(L - inset, inset, iy), P(L - inset, span - inset, iy), P(L - inset, span - inset, hiAt(span - inset)), gables)
      quad(P(inset, inset, iy), P(L - inset, inset, iy), P(L - inset, inset, hiAt(inset)), P(inset, inset, hiAt(inset)), gables)
      return
    }
    const h = (span / 2) * Math.tan((25 * Math.PI) / 180)
    const yR = yE + h
    if (style === 'gable') {
      quad(P(0, 0, yE), P(L, 0, yE), P(L, span / 2, yR), P(0, span / 2, yR))
      quad(P(0, span, yE), P(0, span / 2, yR), P(L, span / 2, yR), P(L, span, yE))
      // gable end walls, set back to the wall line
      const ins = OH, ySet = y0
      const yAt = (v: number) => yE + (h * Math.min(v, span - v)) / (span / 2)
      for (const u of [ins, L - ins]) {
        tri(P(u, ins, ySet), P(u, span / 2, yR), P(u, span - ins, ySet), gables)
        tri(P(u, ins, ySet), P(u, ins, yAt(ins)), P(u, span / 2, yR), gables)
        tri(P(u, span - ins, ySet), P(u, span / 2, yR), P(u, span - ins, yAt(span - ins)), gables)
      }
      return
    }
    // hip
    const r0 = Math.min(span / 2, L / 2)
    quad(P(0, 0, yE), P(L, 0, yE), P(L - r0, span / 2, yR), P(r0, span / 2, yR))
    quad(P(L, span, yE), P(0, span, yE), P(r0, span / 2, yR), P(L - r0, span / 2, yR))
    tri(P(0, span, yE), P(0, 0, yE), P(r0, span / 2, yR))
    tri(P(L, 0, yE), P(L, span, yE), P(L - r0, span / 2, yR))
  })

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
