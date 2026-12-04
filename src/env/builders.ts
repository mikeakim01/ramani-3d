/**
 * Built-in environment assets as three.js geometry. Each asset is a few parts (one merged
 * geometry per material), built once and cached, so placed copies share geometry and a
 * planting zone can draw hundreds of them as instances.
 *
 * Units: metres, origin at the asset's footprint centre on the ground, +Y up, front = +Z.
 */
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { assetById, MATERIALS, type AssetDef } from './catalog'
import { partGeometry } from './files'
import { interior } from './interior'
import { buildRoof, type RoofStyle } from '../roof'

export interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; shadow: boolean }
export type Detail = 'high' | 'low'

// ------------------------------------------------------------------ materials

const matCache = new Map<string, THREE.Material>()

/** shared standard material by key; `vc` = multiply by vertex colours */
export function mat(key: string, colour: string, rough = 0.85, o: { metal?: number; vc?: boolean; side?: THREE.Side; emissive?: string; ei?: number; transparent?: boolean; opacity?: number } = {}): THREE.Material {
  const k = `${key}|${colour}|${rough}|${JSON.stringify(o)}`
  let m = matCache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: colour, roughness: rough, metalness: o.metal ?? 0, vertexColors: !!o.vc, side: o.side ?? THREE.FrontSide,
      emissive: o.emissive ?? '#000000', emissiveIntensity: o.ei ?? 1, transparent: !!o.transparent, opacity: o.opacity ?? 1,
    })
    m.name = key
    matCache.set(k, m)
  }
  return m
}

/** a catalogue material (or a #rrggbb colour) */
export function swatch(id: string, fallback = '#888888'): THREE.Material {
  if (id.startsWith('#')) return mat('custom', id, 0.8)
  const s = MATERIALS[id]
  return s ? mat(id, s.colour, s.rough, { metal: s.metal }) : mat('custom', fallback, 0.8)
}

/** night glow material for lamps; switched on by the atmosphere */
export const lampGlass = () => mat('lamp', '#fff4d8', 0.3, { emissive: '#ffd9a0', ei: 0 })

// ------------------------------------------------------------------ geometry helpers

/** small deterministic random for repeatable shapes */
export function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

/** move each vertex outward/inward a little (organic blobs); keeps shared vertices together */
function lumpy(g: THREE.BufferGeometry, amt: number, seed: number) {
  const m = mergeVertices(g.deleteAttribute('normal').deleteAttribute('uv'))
  const p = m.attributes.position as THREE.BufferAttribute
  const r = rng(seed)
  for (let i = 0; i < p.count; i++) {
    const k = 1 + (r() - 0.5) * 2 * amt
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * (1 + (r() - 0.5) * amt), p.getZ(i) * k)
  }
  m.computeVertexNormals()
  return m
}

/** per-vertex colour: base colour lightened toward the top and jittered */
function tint(g: THREE.BufferGeometry, colour: string, seed: number, var_ = 0.12, topLight = 0.18) {
  const p = g.attributes.position as THREE.BufferAttribute
  g.computeBoundingBox()
  const bb = g.boundingBox!
  const c = new THREE.Color(colour), o = new THREE.Color()
  const r = rng(seed)
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - bb.min.y) / (bb.max.y - bb.min.y || 1)
    const k = 1 - var_ / 2 + r() * var_ + (t - 0.5) * topLight
    o.copy(c).multiplyScalar(k)
    col[i * 3] = o.r; col[i * 3 + 1] = o.g; col[i * 3 + 2] = o.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

const nonIndexed = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g)
/** merge into one geometry, normalising attributes (position, normal, color) */
function merge(gs: THREE.BufferGeometry[], withColour = true): THREE.BufferGeometry {
  const ready = gs.map((g) => {
    let n = nonIndexed(g)
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') n.deleteAttribute(k)
    if (!n.attributes.normal) n.computeVertexNormals()
    if (withColour && !n.attributes.color) n = tint(n, '#ffffff', 1, 0, 0)
    if (!withColour && n.attributes.color) n.deleteAttribute('color')
    return n
  })
  const m = mergeGeometries(ready)!
  m.computeBoundingSphere()
  return m
}

const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1) => {
  const sc = Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s)
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), sc))
  return g
}

/** a trunk following a curve: radius r0 at the base to r1 at the top */
function trunk(points: THREE.Vector3[], r0: number, r1: number, radial = 7, rings = true) {
  const curve = new THREE.CatmullRomCurve3(points)
  const seg = Math.max(4, points.length * 3)
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false)
  // taper the tube and add palm-style rings
  const p = g.attributes.position as THREE.BufferAttribute
  const n = (radial + 1)
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    const c = curve.getPoint(t)
    const r = (r0 + (r1 - r0) * t) * (rings ? 1 + 0.06 * Math.sin(t * seg * 3.1) : 1)
    for (let j = 0; j < n; j++) {
      const k = i * n + j
      const v = new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)).sub(c)
      v.setLength(r)
      p.setXYZ(k, c.x + v.x, c.y + v.y, c.z + v.z)
    }
  }
  g.computeVertexNormals()
  return g
}

/**
 * A palm frond: a midrib arching out and drooping, with leaflets as a thin double-sided
 * strip that narrows to the tip. Built pointing along +X from the origin.
 */
function frond(len: number, width: number, droop: number, seed: number) {
  const r = rng(seed)
  const N = 10
  const pos: number[] = [], idx: number[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const x = t * len
    const y = Math.sin(t * Math.PI * 0.55) * len * 0.22 - droop * t * t * len
    const w = width * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (0.9 + r() * 0.2)
    // leaflets hang down a little: a shallow V across the frond
    pos.push(x, y - w * 0.25, -w, x, y + 0.01, 0, x, y - w * 0.25, w)
    if (i < N) {
      const a = i * 3, b = (i + 1) * 3
      idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** a ring of fronds around (0, y, 0) */
function crown(y: number, count: number, len: number, width: number, droop: number, seed: number, colour: string, lean = 0) {
  const r = rng(seed)
  const gs: THREE.BufferGeometry[] = []
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI * 2 + r() * 0.3
    const up = 0.35 - r() * 0.75 + (i % 3 === 0 ? 0.4 : 0)
    const f = frond(len * (0.8 + r() * 0.3), width, droop + r() * 0.15, seed + i)
    f.applyMatrix4(new THREE.Matrix4().makeRotationZ(up))
    f.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw))
    f.translate(lean, y, 0)
    gs.push(tint(nonIndexed(f), colour, seed + i, 0.18, 0.25))
  }
  return gs
}

/** a canopy of a few lumpy blobs */
function blobs(list: [number, number, number, number][], colour: string, seed: number, detail = 1, sq = 1) {
  return list.map(([x, y, z, rad], i) => {
    const g = lumpy(new THREE.IcosahedronGeometry(rad, detail), 0.22, seed + i)
    at(g, x, y, z, 0, 0, 0, [1, sq, 1])
    return tint(nonIndexed(g), colour, seed * 7 + i)
  })
}

const leafMat = (side: THREE.Side = THREE.FrontSide) => mat('leaf', '#ffffff', 0.82, { vc: true, side })
const barkMat = (c = '#6b5240') => mat('bark', c, 0.95)

// ------------------------------------------------------------------ trees

function palm(royal: boolean, d: Detail): Part[] {
  const H = royal ? 11 : 8.4
  const pts = royal
    ? [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, H * 0.5, 0), new THREE.Vector3(0, H, 0)]
    : [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.35, H * 0.35, 0), new THREE.Vector3(1.2, H * 0.7, 0), new THREE.Vector3(2.0, H, 0)]
  const top = pts[pts.length - 1]
  const tr = trunk(pts, royal ? 0.3 : 0.24, royal ? 0.22 : 0.15, d === 'high' ? 8 : 5, d === 'high')
  const parts: Part[] = [{ geo: merge([tr], false), mat: barkMat(royal ? '#9b9488' : '#7a6650'), shadow: true }]
  const leaf: THREE.BufferGeometry[] = []
  if (royal) {
    // the green crown shaft under the fronds
    leaf.push(tint(nonIndexed(at(new THREE.CylinderGeometry(0.2, 0.25, 1.6, 8), top.x, top.y + 0.6, top.z)), '#5f7f3a', 3))
  }
  leaf.push(...crown(top.y + (royal ? 1.3 : 0.1), d === 'high' ? (royal ? 14 : 12) : 7, royal ? 4.2 : 4.6, royal ? 0.55 : 0.6, royal ? 0.55 : 0.75, royal ? 11 : 21, royal ? '#4f8a33' : '#5a8f35', top.x))
  parts.push({ geo: merge(leaf), mat: leafMat(THREE.DoubleSide), shadow: true })
  if (!royal && d === 'high') {
    const nuts: THREE.BufferGeometry[] = []
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2
      nuts.push(at(new THREE.SphereGeometry(0.13, 8, 6), top.x + Math.cos(a) * 0.25, top.y - 0.15 - (i % 2) * 0.12, Math.sin(a) * 0.25))
    }
    parts.push({ geo: merge(nuts, false), mat: mat('coconut', '#6b5a2a', 0.7), shadow: true })
  }
  return parts
}

function broadleaf(kind: 'shade' | 'acacia' | 'flame' | 'citrus' | 'maple', d: Detail): Part[] {
  const det = d === 'high' ? 1 : 0
  const parts: Part[] = []
  if (kind === 'acacia') {
    // forked trunk, then a wide flat umbrella
    const t1 = trunk([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.2, 1.8, 0), new THREE.Vector3(1.4, 4.4, 0.3), new THREE.Vector3(2.2, 5.6, 0.2)], 0.28, 0.1, 6, false)
    const t2 = trunk([new THREE.Vector3(0.2, 1.8, 0), new THREE.Vector3(-0.9, 3.8, -0.4), new THREE.Vector3(-2, 5.5, -0.6)], 0.2, 0.08, 6, false)
    parts.push({ geo: merge([t1, t2], false), mat: barkMat('#5c4a3a'), shadow: true })
    parts.push({ geo: merge(blobs([[0, 6.1, 0, 2.6], [2.6, 5.9, 0.6, 2.2], [-2.6, 5.9, -0.4, 2.3], [0.4, 6.0, 2.4, 2], [-0.2, 6.0, -2.4, 2]], '#6d8a3a', 41, det, 0.32)), mat: leafMat(), shadow: true })
    return parts
  }
  if (kind === 'maple') {
    const t = trunk([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.3, 1.2, 0), new THREE.Vector3(-0.1, 2.2, 0.2)], 0.12, 0.06, 6, false)
    parts.push({ geo: merge([t], false), mat: barkMat('#4a3a33'), shadow: true })
    parts.push({ geo: merge(blobs([[0, 2.7, 0, 1.4], [1.1, 2.4, 0.3, 1.0], [-1.0, 2.5, -0.3, 1.1], [0.2, 3.3, 0.2, 0.9]], '#b3312a', 51, det, 0.7)), mat: leafMat(), shadow: true })
    return parts
  }
  const spec = {
    shade: { h: 2.4, r: 0.32, c: '#3f6b2c', bl: [[0, 4.8, 0, 2.9], [1.9, 4.2, 0.6, 2.1], [-1.8, 4.3, -0.5, 2.2], [0.4, 6.0, -0.3, 2.0], [-0.5, 4.4, 1.9, 1.9], [0.6, 4.3, -1.9, 1.9]] },
    flame: { h: 2.6, r: 0.3, c: '#c8392a', bl: [[0, 5.2, 0, 2.6], [2.2, 4.9, 0.4, 2], [-2.2, 4.9, -0.4, 2.1], [0.3, 5.3, 2.1, 1.9], [-0.3, 5.2, -2.1, 1.9]] },
    citrus: { h: 1.0, r: 0.12, c: '#3d6a2a', bl: [[0, 2.4, 0, 1.5], [0.6, 2.0, 0.4, 1.1], [-0.6, 2.1, -0.3, 1.1], [0, 3.1, 0, 1.0]] },
  }[kind]
  const t = trunk([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.1, spec.h * 0.6, 0.05), new THREE.Vector3(0, spec.h + 0.6, 0)], spec.r, spec.r * 0.5, 7, false)
  const branches: THREE.BufferGeometry[] = [t]
  if (kind !== 'citrus' && d === 'high') {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4
      branches.push(trunk([new THREE.Vector3(0, spec.h, 0), new THREE.Vector3(Math.cos(a) * 1.2, spec.h + 1.2, Math.sin(a) * 1.2), new THREE.Vector3(Math.cos(a) * 2, spec.h + 2, Math.sin(a) * 2)], spec.r * 0.45, 0.05, 5, false))
    }
  }
  parts.push({ geo: merge(branches, false), mat: barkMat(kind === 'flame' ? '#6e6258' : '#5a4636'), shadow: true })
  const sq = kind === 'flame' ? 0.6 : kind === 'shade' ? 0.8 : 0.9
  const leaves = blobs(spec.bl as [number, number, number, number][], spec.c, kind.length * 13, det, sq)
  if (kind === 'flame') leaves.push(...blobs([[0, 4.7, 0, 2.4], [1.6, 4.5, 1.3, 1.6], [-1.6, 4.5, -1.3, 1.6]], '#4a6b2e', 77, det, 0.45))
  parts.push({ geo: merge(leaves), mat: leafMat(), shadow: true })
  if (kind === 'citrus' && d === 'high') {
    const r = rng(9)
    const fruit: THREE.BufferGeometry[] = []
    for (let i = 0; i < 22; i++) {
      const a = r() * Math.PI * 2, e = r() * 1.2 - 0.3
      fruit.push(at(new THREE.SphereGeometry(0.08, 6, 5), Math.cos(a) * 1.35 * Math.cos(e), 2.4 + Math.sin(e) * 1.2, Math.sin(a) * 1.35 * Math.cos(e)))
    }
    parts.push({ geo: merge(fruit, false), mat: mat('orange', '#ef8a1f', 0.6), shadow: false })
  }
  return parts
}

function cypress(d: Detail): Part[] {
  const t = trunk([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)], 0.15, 0.12, 6, false)
  const g = lumpy(new THREE.SphereGeometry(1, d === 'high' ? 14 : 8, d === 'high' ? 12 : 6), 0.08, 5)
  at(g, 0, 4.4, 0, 0, 0, 0, [0.75, 3.7, 0.75])
  return [
    { geo: merge([t], false), mat: barkMat('#5c4a3c'), shadow: true },
    { geo: merge([tint(nonIndexed(g), '#2c4a26', 17, 0.15, 0.2)]), mat: leafMat(), shadow: true },
  ]
}

function banana(d: Detail): Part[] {
  const stem = trunk([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.05, 1.4, 0), new THREE.Vector3(0, 2.4, 0)], 0.14, 0.11, 7, false)
  const leaves: THREE.BufferGeometry[] = []
  const n = d === 'high' ? 8 : 5
  for (let i = 0; i < n; i++) {
    const f = frond(2.2, 0.42, 0.55, 90 + i)
    f.applyMatrix4(new THREE.Matrix4().makeRotationZ(0.9 - (i % 3) * 0.25))
    f.applyMatrix4(new THREE.Matrix4().makeRotationY((i / n) * Math.PI * 2))
    f.translate(0, 2.3, 0)
    leaves.push(tint(nonIndexed(f), '#6a9a35', 90 + i, 0.15, 0.2))
  }
  return [
    { geo: merge([stem], false), mat: mat('stem', '#7d8c4a', 0.8), shadow: true },
    { geo: merge(leaves), mat: leafMat(THREE.DoubleSide), shadow: true },
  ]
}

// ------------------------------------------------------------------ plants

function plant(id: string, m: string | null, d: Detail): Part[] {
  const det = d === 'high' ? 1 : 0
  const leaf = (_c: string) => leafMat()
  const colour = (fallback: string) => (m && MATERIALS[m] ? MATERIALS[m].colour : m?.startsWith('#') ? m : fallback)
  switch (id) {
    case 'plant.shrub':
      return [{ geo: merge(blobs([[0, 0.55, 0, 0.65], [0.35, 0.45, 0.2, 0.45], [-0.3, 0.5, -0.2, 0.5]], colour('#4f7f34'), 3, det, 0.85)), mat: leaf(''), shadow: true }]
    case 'plant.boxwood':
      return [{ geo: merge([tint(nonIndexed(lumpy(new THREE.IcosahedronGeometry(0.4, 2), 0.05, 4).translate(0, 0.4, 0)), colour('#2f5a28'), 4, 0.1, 0.15)]), mat: leaf(''), shadow: true }]
    case 'plant.hedge': {
      const g = lumpy(new THREE.BoxGeometry(2, 1.2, 0.7, 6, 3, 2), 0.06, 6)
      g.translate(0, 0.6, 0)
      return [{ geo: merge([tint(nonIndexed(g), colour('#2f5a28'), 6, 0.14, 0.2)]), mat: leaf(''), shadow: true }]
    }
    case 'plant.bougainvillea': {
      const fc = colour('#c2307a')
      return [
        { geo: merge(blobs([[0, 0.8, 0, 0.8], [0.5, 0.6, 0.3, 0.55], [-0.4, 0.7, -0.3, 0.6]], '#3d6a2c', 7, det, 0.9)), mat: leaf(''), shadow: true },
        { geo: merge(blobs([[0.3, 1.1, 0.3, 0.5], [-0.4, 0.9, 0.2, 0.45], [0.1, 0.9, -0.5, 0.45], [0.6, 0.6, -0.2, 0.35]], fc, 8, det, 0.8)), mat: leaf(''), shadow: false },
      ]
    }
    case 'plant.flowers': case 'plant.flowerbed': {
      const bed = id === 'plant.flowerbed'
      const r = rng(bed ? 12 : 13)
      const stems: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = []
      const mixed = ['#c8322c', '#f0c23a', '#f2efe8', '#7a4bb0', '#e07b2a', '#c2307a']
      const n = bed ? (d === 'high' ? 70 : 24) : (d === 'high' ? 14 : 6)
      const W = bed ? 2.2 : 0.6, D = bed ? 1.0 : 0.6
      for (let i = 0; i < n; i++) {
        const x = (r() - 0.5) * W, z = (r() - 0.5) * D, h = 0.25 + r() * 0.25
        stems.push(tint(nonIndexed(at(new THREE.ConeGeometry(0.07, h, 4), x, h / 2 + (bed ? 0.18 : 0), z)), '#4a7a30', i))
        const c = m === 'flower.mixed' || (!m && bed) ? mixed[i % mixed.length] : colour('#f0c23a')
        heads.push(tint(nonIndexed(at(new THREE.IcosahedronGeometry(0.06, 0), x, h + (bed ? 0.2 : 0.02), z)), c, i + 50, 0.1, 0))
      }
      const parts: Part[] = [
        { geo: merge(stems), mat: leaf(''), shadow: false },
        { geo: merge(heads), mat: mat('petal', '#ffffff', 0.7, { vc: true }), shadow: false },
      ]
      if (bed) {
        parts.push({ geo: merge([at(new THREE.BoxGeometry(2.4, 0.2, 1.2), 0, 0.1, 0)], false), mat: mat('bedsoil', '#4f3626', 1), shadow: true })
        parts.push({ geo: merge([at(new THREE.BoxGeometry(2.5, 0.24, 0.06), 0, 0.12, 0.62), at(new THREE.BoxGeometry(2.5, 0.24, 0.06), 0, 0.12, -0.62), at(new THREE.BoxGeometry(0.06, 0.24, 1.3), 1.22, 0.12, 0), at(new THREE.BoxGeometry(0.06, 0.24, 1.3), -1.22, 0.12, 0)], false), mat: swatch('stone.light'), shadow: true })
      }
      return parts
    }
    case 'plant.agave': {
      const gs: THREE.BufferGeometry[] = []
      for (let i = 0; i < (d === 'high' ? 16 : 8); i++) {
        const a = (i / 16) * Math.PI * 2 * (d === 'high' ? 1 : 2)
        const g = new THREE.ConeGeometry(0.09, 0.95, 4)
        g.translate(0, 0.47, 0)
        g.applyMatrix4(new THREE.Matrix4().makeRotationZ(0.35 + (i % 3) * 0.25))
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(a))
        gs.push(tint(nonIndexed(g), '#7c9a8a', i, 0.1, 0.2))
      }
      return [{ geo: merge(gs), mat: leaf(''), shadow: true }]
    }
    case 'plant.bird': {
      const gs: THREE.BufferGeometry[] = []
      for (let i = 0; i < (d === 'high' ? 9 : 5); i++) {
        const a = (i / 9) * Math.PI * 2 * (d === 'high' ? 1 : 1.8)
        const stem = at(new THREE.CylinderGeometry(0.015, 0.02, 1.1, 4), 0, 0.55, 0)
        const blade = at(new THREE.SphereGeometry(0.22, 6, 4), 0, 1.2, 0, 0, 0, 0, [0.6, 1.6, 0.12])
        const g = merge([stem, blade], false)
        g.applyMatrix4(new THREE.Matrix4().makeRotationZ(0.25 + (i % 2) * 0.15))
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(a))
        gs.push(tint(g, '#3f6f3a', i, 0.1, 0.25))
      }
      const flower = at(new THREE.ConeGeometry(0.06, 0.35, 4), 0.25, 1.35, 0, 0, 0, -1.3)
      return [
        { geo: merge(gs), mat: leaf(''), shadow: true },
        { geo: merge([flower], false), mat: mat('bop', '#f08a1c', 0.6), shadow: false },
      ]
    }
    case 'plant.grasses': {
      const gs: THREE.BufferGeometry[] = []
      const r = rng(31)
      for (let i = 0; i < (d === 'high' ? 40 : 14); i++) {
        const g = new THREE.ConeGeometry(0.02, 0.9 + r() * 0.3, 3)
        g.translate(0, 0.45, 0)
        g.applyMatrix4(new THREE.Matrix4().makeRotationZ((r() - 0.5) * 0.7))
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(r() * Math.PI * 2))
        gs.push(tint(nonIndexed(g), '#b8a978', i, 0.15, 0.35))
      }
      return [{ geo: merge(gs), mat: leaf(''), shadow: false }]
    }
    case 'plant.bamboo': {
      const canes: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = []
      const r = rng(77)
      for (let i = 0; i < (d === 'high' ? 14 : 6); i++) {
        const x = (r() - 0.5) * 0.9, z = (r() - 0.5) * 0.9, h = 3.5 + r() * 1.2
        canes.push(tint(nonIndexed(at(new THREE.CylinderGeometry(0.03, 0.035, h, 5), x, h / 2, z, (r() - 0.5) * 0.1, 0, (r() - 0.5) * 0.1)), '#8a9a4a', i, 0.15, 0.1))
        leaves.push(...blobs([[x, h * 0.75, z, 0.35], [x, h * 0.95, z, 0.3]], '#5f8a35', 100 + i, 0, 1.6))
      }
      return [
        { geo: merge(canes), mat: mat('cane', '#ffffff', 0.6, { vc: true }), shadow: true },
        { geo: merge(leaves), mat: leaf(''), shadow: true },
      ]
    }
    case 'plant.pot': {
      const pot = new THREE.CylinderGeometry(0.28, 0.2, 0.5, d === 'high' ? 18 : 8)
      pot.translate(0, 0.25, 0)
      return [
        { geo: merge([pot], false), mat: swatch(m ?? 'pot.terracotta'), shadow: true },
        { geo: merge(blobs([[0, 0.8, 0, 0.32], [0.15, 0.95, 0.05, 0.22], [-0.12, 0.9, -0.08, 0.22]], '#4f7f34', 61, det, 1.1)), mat: leaf(''), shadow: true },
      ]
    }
  }
  return []
}

// ------------------------------------------------------------------ outdoor and lights

const box = (w: number, h: number, dd: number, x: number, y: number, z: number, ry = 0) => at(new THREE.BoxGeometry(w, h, dd), x, y, z, 0, ry, 0)
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 12) => at(new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z)

function outdoor(id: string, m: string | null, d: Detail): Part[] {
  const seg = d === 'high' ? 20 : 10
  const M = (fallback: string) => swatch(m ?? fallback)
  switch (id) {
    case 'outdoor.bench': {
      const slats = [0, 1, 2, 3].map((i) => box(1.6, 0.035, 0.1, 0, 0.45, -0.18 + i * 0.12))
      const back = [0, 1, 2].map((i) => box(1.6, 0.1, 0.03, 0, 0.6 + i * 0.12, -0.27, 0))
      const legs = [-0.7, 0.7].flatMap((x) => [box(0.06, 0.45, 0.5, x, 0.225, 0), box(0.06, 0.45, 0.04, x, 0.67, -0.27)])
      return [
        { geo: merge([...slats, ...back], false), mat: M('wood.teak'), shadow: true },
        { geo: merge(legs, false), mat: swatch('metal.black'), shadow: true },
      ]
    }
    case 'outdoor.table': {
      const top = cyl(0.55, 0.55, 0.04, 0, 0.74, 0, seg)
      const leg = cyl(0.04, 0.06, 0.72, 0, 0.36, 0, 8)
      const chairs: THREE.BufferGeometry[] = []
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4
        const cx = Math.cos(a) * 0.9, cz = Math.sin(a) * 0.9
        const ch = [box(0.45, 0.04, 0.45, 0, 0.45, 0), box(0.45, 0.45, 0.04, 0, 0.68, -0.22), ...[[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].map(([x, z]) => box(0.03, 0.45, 0.03, x, 0.225, z))]
        const g = merge(ch, false)
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(-a - Math.PI / 2))
        g.translate(cx, 0, cz)
        chairs.push(g)
      }
      const pole = cyl(0.02, 0.02, 2.3, 0, 1.15, 0, 6)
      const shade = at(new THREE.ConeGeometry(1.3, 0.45, d === 'high' ? 8 : 6, 1, true), 0, 2.2, 0)
      return [
        { geo: merge([top, leg, ...chairs], false), mat: M('wood.teak'), shadow: true },
        { geo: merge([pole], false), mat: swatch('metal.black'), shadow: true },
        { geo: merge([shade], false), mat: mat('canvas', '#efe9dc', 0.95, { side: THREE.DoubleSide }), shadow: true },
      ]
    }
    case 'outdoor.lounger': {
      const bed = box(0.65, 0.08, 1.3, 0, 0.32, 0.25)
      const back = at(new THREE.BoxGeometry(0.65, 0.08, 0.7), 0, 0.52, -0.6, -0.7, 0, 0)
      const frame = [box(0.04, 0.3, 1.9, -0.3, 0.15, 0), box(0.04, 0.3, 1.9, 0.3, 0.15, 0)]
      return [
        { geo: merge([bed, back], false), mat: M('fabric.white'), shadow: true },
        { geo: merge(frame, false), mat: swatch('wood.teak'), shadow: true },
      ]
    }
    case 'outdoor.pergola': {
      const posts = [[-1.9, -1.4], [1.9, -1.4], [-1.9, 1.4], [1.9, 1.4]].map(([x, z]) => box(0.15, 2.5, 0.15, x, 1.25, z))
      const beams = [box(4.3, 0.2, 0.12, 0, 2.55, -1.4), box(4.3, 0.2, 0.12, 0, 2.55, 1.4)]
      const rafters = Array.from({ length: 9 }, (_, i) => box(0.06, 0.16, 3.4, -1.9 + i * 0.475, 2.72, 0))
      return [{ geo: merge([...posts, ...beams, ...rafters], false), mat: M('wood.teak'), shadow: true }]
    }
    case 'outdoor.fountain': {
      const basin = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(1.2, 0), new THREE.Vector2(1.2, 0.45), new THREE.Vector2(1.05, 0.45), new THREE.Vector2(1.05, 0.15), new THREE.Vector2(0, 0.15)], seg)
      const column = cyl(0.12, 0.16, 1.0, 0, 0.6, 0, 10)
      const bowl = new THREE.LatheGeometry([new THREE.Vector2(0, 1.05), new THREE.Vector2(0.55, 1.15), new THREE.Vector2(0.6, 1.25), new THREE.Vector2(0.5, 1.22), new THREE.Vector2(0, 1.12)], seg)
      const top = cyl(0.05, 0.08, 0.35, 0, 1.4, 0, 8)
      const water = at(new THREE.CircleGeometry(1.05, seg), 0, 0.38, 0, -Math.PI / 2)
      const water2 = at(new THREE.CircleGeometry(0.5, seg), 0, 1.2, 0, -Math.PI / 2)
      return [
        { geo: merge([basin, column, bowl, top], false), mat: M('stone.light'), shadow: true },
        { geo: merge([water, water2], false), mat: waterMat(), shadow: false },
      ]
    }
    case 'outdoor.pool': {
      const W = 9, D = 4.5, c = 0.35
      const coping = [box(W + 2 * c, 0.12, c, 0, 0.06, -(D + c) / 2), box(W + 2 * c, 0.12, c, 0, 0.06, (D + c) / 2), box(c, 0.12, D, -(W + c) / 2, 0.06, 0), box(c, 0.12, D, (W + c) / 2, 0.06, 0)]
      const water = at(new THREE.PlaneGeometry(W, D), 0, 0.04, 0, -Math.PI / 2)
      const steps = [0, 1, 2].map((i) => box(1.4, 0.04, 0.3, -W / 2 + 0.7, 0.02, -D / 2 + 0.15 + i * 0.3))
      return [
        { geo: merge(coping, false), mat: swatch('stone.light'), shadow: true },
        { geo: merge([water], false), mat: poolWater(m ?? 'tile.blue'), shadow: false },
        { geo: merge(steps, false), mat: swatch('tile.white'), shadow: false },
      ]
    }
    case 'outdoor.stones': {
      const r = rng(5)
      const gs = [[0, 0, 0.45], [0.75, 0.2, 0.3], [-0.6, -0.25, 0.35], [0.3, -0.45, 0.2], [-0.15, 0.45, 0.22]].map(([x, z, s], i) => {
        const g = lumpy(new THREE.IcosahedronGeometry(s, d === 'high' ? 1 : 0), 0.3, 40 + i)
        at(g, x, s * 0.45, z, 0, r() * 3, 0, [1.2, 0.75, 1])
        return g
      })
      return [{ geo: merge(gs, false), mat: M('stone.light'), shadow: true }]
    }
    case 'outdoor.planter': {
      const sides = [box(2.4, 0.6, 0.08, 0, 0.3, 0.36), box(2.4, 0.6, 0.08, 0, 0.3, -0.36), box(0.08, 0.6, 0.8, 1.16, 0.3, 0), box(0.08, 0.6, 0.8, -1.16, 0.3, 0)]
      return [
        { geo: merge(sides, false), mat: M('concrete'), shadow: true },
        { geo: merge([box(2.25, 0.05, 0.65, 0, 0.55, 0)], false), mat: mat('bedsoil', '#4f3626', 1), shadow: false },
        { geo: merge(blobs([[-0.7, 0.75, 0, 0.32], [0, 0.78, 0, 0.36], [0.7, 0.75, 0, 0.32]], '#4f7f34', 71, d === 'high' ? 1 : 0, 0.8)), mat: leafMat(), shadow: true },
      ]
    }
    case 'outdoor.lantern': {
      const g = [cyl(0.25, 0.3, 0.12, 0, 0.06, 0, 6), cyl(0.07, 0.09, 0.55, 0, 0.4, 0, 6), cyl(0.2, 0.2, 0.08, 0, 0.71, 0, 6), at(new THREE.ConeGeometry(0.34, 0.25, 6), 0, 1.12, 0), cyl(0.05, 0.02, 0.12, 0, 1.3, 0, 6)]
      return [
        { geo: merge(g, false), mat: M('stone.light'), shadow: true },
        { geo: merge([box(0.24, 0.24, 0.24, 0, 0.87, 0)], false), mat: lampGlass(), shadow: false },
      ]
    }
    case 'light.bollard':
      return [
        { geo: merge([cyl(0.08, 0.09, 0.62, 0, 0.31, 0, 10), cyl(0.1, 0.1, 0.05, 0, 0.8, 0, 10)], false), mat: M('metal.black'), shadow: true },
        { geo: merge([cyl(0.075, 0.075, 0.14, 0, 0.7, 0, 10)], false), mat: lampGlass(), shadow: false },
      ]
    case 'light.post':
      return [
        { geo: merge([cyl(0.06, 0.09, 3.0, 0, 1.5, 0, 8), cyl(0.15, 0.18, 0.15, 0, 0.075, 0, 8), at(new THREE.ConeGeometry(0.28, 0.2, 8), 0, 3.32, 0)], false), mat: M('metal.black'), shadow: true },
        { geo: merge([at(new THREE.SphereGeometry(0.17, 10, 8), 0, 3.12, 0)], false), mat: lampGlass(), shadow: false },
      ]
    case 'light.spot':
      return [
        { geo: merge([cyl(0.07, 0.09, 0.12, 0, 0.06, 0, 8)], false), mat: M('metal.black'), shadow: false },
        { geo: merge([at(new THREE.CircleGeometry(0.06, 8), 0, 0.125, 0, -Math.PI / 2)], false), mat: lampGlass(), shadow: false },
      ]
  }
  return []
}

export const waterMat = () => mat('water', '#5aa8c8', 0.08, { metal: 0.1, transparent: true, opacity: 0.85 })
const poolWater = (tile: string) => mat('pool', MATERIALS[tile]?.colour ?? '#2b8fc4', 0.06, { metal: 0.05, transparent: true, opacity: 0.9 })

// ------------------------------------------------------------------ catalogue → parts

const partCache = new Map<string, Part[]>()

/** the parts of an asset, built once per (asset, material, detail) */
export function partsOf(id: string, material: string | null = null, d: Detail = 'high'): Part[] {
  const k = `${id}|${material ?? ''}|${d}`
  let p = partCache.get(k)
  if (p) return p
  if (id === 'tree.palm') p = palm(true, d)
  else if (id === 'tree.coconut') p = palm(false, d)
  else if (id === 'tree.shade') p = broadleaf('shade', d)
  else if (id === 'tree.acacia') p = broadleaf('acacia', d)
  else if (id === 'tree.flame') p = broadleaf('flame', d)
  else if (id === 'tree.citrus') p = broadleaf('citrus', d)
  else if (id === 'tree.maple') p = broadleaf('maple', d)
  else if (id === 'tree.cypress') p = cypress(d)
  else if (id === 'tree.banana') p = banana(d)
  else if (id.startsWith('int.')) p = interior(id, material, assetById(id)?.materials[0] ?? 'lacquer.white')
  else if (id.startsWith('plant.')) p = plant(id, material, d)
  else p = outdoor(id, material, d)
  partCache.set(k, p)
  return p
}

/** does the catalogue entry have a builder (no dead library items) */
export const buildable = (id: string) => partsOf(id, null, 'low').length > 0

/**
 * A placeable object: a group of meshes sharing the cached parts. Trees get a level of
 * detail: the simpler parts beyond ~45 m.
 */
export function makeObject(id: string, material: string | null): THREE.Object3D {
  const def = assetById(id)
  if (def?.file) return makeFileObject(def, material)
  const build = (d: Detail) => {
    const g = new THREE.Group()
    for (const p of partsOf(id, material, d)) {
      const mesh = new THREE.Mesh(p.geo, p.mat)
      mesh.castShadow = p.shadow
      mesh.receiveShadow = true
      g.add(mesh)
    }
    return g
  }
  if (id.startsWith('tree.')) {
    const lod = new THREE.LOD()
    lod.addLevel(build('high'), 0)
    lod.addLevel(build('low'), 45)
    return lod
  }
  return build('high')
}

/**
 * An asset from a model file: its shared mesh in the chosen finish, or, while the file
 * is still loading, a faint box of its size so the layout reads straight away.
 */
export function makeFileObject(def: AssetDef, material: string | null): THREE.Object3D {
  const g = new THREE.Group()
  const geo = partGeometry(def.file!)
  if (geo) {
    const m = new THREE.Mesh(geo, swatch(material ?? def.materials[0] ?? 'metal.grey'))
    // geometry and material are shared by every copy: never disposed with one of them
    m.userData.shared = true
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
  } else {
    const [w, d, h] = def.dims
    const box = new THREE.BoxGeometry(w, h, d)
    box.translate(0, h / 2, 0)
    const m = new THREE.Mesh(box, mat('file-loading', '#9aa3ab', 0.9, { transparent: true, opacity: 0.22 }))
    m.userData.owned = true
    m.userData.placeholder = true
    g.add(m)
  }
  return g
}

// ------------------------------------------------------------------ neighbouring houses

/**
 * A neighbouring house, simpler than the main building on purpose: a body per storey,
 * window bands, a door, a roof, and (bungalow) a veranda. Built centred, front = +Z.
 */
export function makeHouse(style: string, w: number, d: number, storeys: number, roof: RoofStyle, colour: string, roofColour: string): THREE.Group {
  const g = new THREE.Group()
  const H = 2.9
  const wall = mat('nb-wall', colour, 0.9)
  const glass = mat('nb-glass', '#2c3a44', 0.15, { metal: 0.3 })
  const trim = mat('nb-trim', '#f1eee8', 0.8)
  const body: THREE.BufferGeometry[] = [], win: THREE.BufferGeometry[] = [], tr: THREE.BufferGeometry[] = []
  for (let s = 0; s < storeys; s++) {
    // the upper floor of a modern house steps back and overhangs a little
    const inset = style === 'modern' && s === 1 ? 0.6 : 0
    const ww = w - inset * 2, dd = d - (style === 'villa' && s === 1 ? 3 : 0)
    const oz = style === 'villa' && s === 1 ? -1.5 : 0
    body.push(box(ww, H, dd, 0, s * H + H / 2 + 0.3, oz))
    if (s > 0) tr.push(box(ww + 0.2, 0.25, dd + 0.2, 0, s * H + 0.3, oz))
    // windows on all four sides
    const nx = Math.max(2, Math.floor(ww / 2.6)), nz = Math.max(1, Math.floor(dd / 3))
    for (let i = 0; i < nx; i++) {
      const x = -ww / 2 + (i + 0.5) * (ww / nx)
      const tall = style === 'modern' || style === 'villa'
      const wh = tall ? 1.9 : 1.3, wy = s * H + 0.3 + (tall ? 1.15 : 1.5)
      if (!(s === 0 && i === Math.floor(nx / 2))) win.push(box(tall ? 1.8 : 1.1, wh, 0.06, x, wy, oz + dd / 2 + 0.01))
      win.push(box(tall ? 1.8 : 1.1, wh, 0.06, x, wy, oz - dd / 2 - 0.01))
    }
    for (let i = 0; i < nz; i++) {
      const z = oz - dd / 2 + (i + 0.5) * (dd / nz)
      win.push(box(0.06, 1.3, 1.1, ww / 2 + 0.01, s * H + 1.8, z), box(0.06, 1.3, 1.1, -ww / 2 - 0.01, s * H + 1.8, z))
    }
  }
  // plinth, door
  tr.push(box(w + 0.3, 0.3, d + 0.3, 0, 0.15, 0))
  const door = box(1.1, 2.2, 0.08, 0, 1.4, d / 2 + 0.03)
  if (style === 'bungalow') {
    // veranda across the front: slab, posts, roof
    tr.push(box(w, 0.25, 2.4, 0, 0.13, d / 2 + 1.2))
    for (let i = 0; i <= 4; i++) tr.push(box(0.18, 2.6, 0.18, -w / 2 + 0.3 + i * ((w - 0.6) / 4), 1.55, d / 2 + 2.2))
  }
  const add = (gs: THREE.BufferGeometry[], m: THREE.Material) => {
    if (!gs.length) return
    const mesh = new THREE.Mesh(merge(gs, false), m)
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
  }
  add(body, wall)
  add(win, glass)
  add(tr, trim)
  add([door], mat('nb-door', '#4a3324', 0.7))
  // roof: the same builder as the main building, on the top storey's rectangle
  const topH = storeys * H + 0.3
  const rw = style === 'modern' && storeys > 1 ? w - 1.2 : w
  const rd = style === 'villa' && storeys > 1 ? d - 3 : d
  const oz = style === 'villa' && storeys > 1 ? -1.5 : 0
  const rect = [{ x0: -rw / 2, z0: oz - rd / 2, x1: rw / 2, z1: oz + rd / 2 }]
  if (roof !== 'none') {
    const r = buildRoof(rect, roof, 0, { roof: mat('nb-roof', roofColour, 0.8), wall: wall, fascia: trim })
    r.position.y = topH
    g.add(r)
  }
  if (style === 'bungalow' && roof !== 'none') g.add(at2(new THREE.Mesh(merge([box(w + 0.4, 0.12, 2.8, 0, 2.95, d / 2 + 1.3)], false), mat('nb-roof', roofColour, 0.8))))
  return g
}
const at2 = (m: THREE.Mesh) => { m.castShadow = m.receiveShadow = true; return m }

/** free everything cached (viewer disposal) */
export function disposeAssets() {
  for (const ps of partCache.values()) for (const p of ps) p.geo.dispose()
  partCache.clear()
  for (const m of matCache.values()) m.dispose()
  matCache.clear()
}
