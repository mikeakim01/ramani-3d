/**
 * Terrain: a heightfield mesh whose standard material is extended to blend painted ground
 * types from a tiled atlas (soft edges between cells), plus instanced grass tufts on the
 * grass cells. Everything is generated in code; the atlas is drawn once on a canvas.
 */
import * as THREE from 'three'
import { GROUNDS, groundIndex } from './catalog'
import { decodeF32, decodeU8, sampleXY, type Quality, type Terrain } from './model'
import { rng } from './builders'

const TILE = 256, COLS = 4
/** metres covered by one repeat of a ground pattern */
const REPEAT = 2.4

// ------------------------------------------------------------------ atlas

let atlas: THREE.CanvasTexture | null = null
/** each tile's average colour (linear), used where the pattern is too small to see */
const avg: THREE.Color[] = []

/** draw one seamless tile per ground type (wrap-around drawing keeps the edges continuous) */
export function groundAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas
  const c = document.createElement('canvas')
  c.width = c.height = TILE * COLS
  const g = c.getContext('2d')!
  GROUNDS.forEach((gd, i) => {
    const ox = (i % COLS) * TILE, oy = Math.floor(i / COLS) * TILE
    g.save()
    g.beginPath(); g.rect(ox, oy, TILE, TILE); g.clip()
    g.fillStyle = gd.colour
    g.fillRect(ox, oy, TILE, TILE)
    const r = rng(i * 97 + 3)
    // draw `f` at (x, y) and at its wrapped copies so the tile repeats seamlessly
    const wrap = (x: number, y: number, f: (x: number, y: number) => void) => {
      for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) f(ox + x + dx, oy + y + dy)
    }
    const shade = (k: number, a = 1) => {
      const c0 = new THREE.Color(gd.colour).multiplyScalar(k)
      return `rgba(${(c0.r * 255) | 0},${(c0.g * 255) | 0},${(c0.b * 255) | 0},${a})`
    }
    if (gd.grass) {
      // blades: short strokes in lighter and darker greens
      const n = gd.id === 'grass.dense' ? 2600 : gd.id === 'grass.cover' ? 1200 : 1900
      for (let k = 0; k < n; k++) {
        const x = r() * TILE, y = r() * TILE, L = 3 + r() * (gd.id === 'grass.tropical' ? 9 : 6)
        const a = -Math.PI / 2 + (r() - 0.5) * 1.2
        g.strokeStyle = shade(0.7 + r() * 0.6, 0.8)
        g.lineWidth = gd.id === 'grass.tropical' ? 1.6 : 1
        wrap(x, y, (X, Y) => { g.beginPath(); g.moveTo(X, Y); g.lineTo(X + Math.cos(a) * L, Y + Math.sin(a) * L); g.stroke() })
      }
      if (gd.id === 'grass.cover') for (let k = 0; k < 160; k++) { const x = r() * TILE, y = r() * TILE; g.fillStyle = shade(1.3, 0.8); wrap(x, y, (X, Y) => { g.beginPath(); g.arc(X, Y, 2.5, 0, 7); g.fill() }) }
    } else if (gd.id === 'ground.gravel') {
      for (let k = 0; k < 1700; k++) { const x = r() * TILE, y = r() * TILE, s = 1.5 + r() * 3; g.fillStyle = shade(0.65 + r() * 0.6); wrap(x, y, (X, Y) => { g.beginPath(); g.ellipse(X, Y, s, s * 0.75, r() * 3, 0, 7); g.fill() }) }
    } else if (gd.id === 'ground.paving' || gd.id === 'ground.concrete') {
      const n = gd.id === 'ground.paving' ? 4 : 2
      const s = TILE / n
      for (let a = 0; a < n; a++) for (let b = 0; b < n * (gd.id === 'ground.paving' ? 2 : 1); b++) {
        const w = gd.id === 'ground.paving' ? s : s, h = gd.id === 'ground.paving' ? s / 2 : s
        const off = gd.id === 'ground.paving' && b % 2 ? s / 2 : 0
        g.fillStyle = shade(0.88 + r() * 0.2)
        wrap(a * w + off, b * h, (X, Y) => g.fillRect(X + 1.5, Y + 1.5, w - 3, h - 3))
      }
      for (let k = 0; k < 2500; k++) { const x = r() * TILE, y = r() * TILE; g.fillStyle = shade(0.8 + r() * 0.4, 0.35); g.fillRect(ox + x, oy + y, 1.5, 1.5) }
    } else if (gd.id === 'ground.path') {
      g.fillStyle = '#5f8f3a'; g.fillRect(ox, oy, TILE, TILE)
      for (let k = 0; k < 900; k++) { const x = r() * TILE, y = r() * TILE; g.strokeStyle = `rgba(70,110,45,.8)`; wrap(x, y, (X, Y) => { g.beginPath(); g.moveTo(X, Y); g.lineTo(X + 1, Y - 5); g.stroke() }) }
      for (const [x, y] of [[64, 64], [192, 64], [64, 192], [192, 192]]) { g.fillStyle = shade(0.95 + r() * 0.15); wrap(x, y, (X, Y) => { g.beginPath(); g.ellipse(X, Y, 46, 38, r(), 0, 7); g.fill() }) }
    } else {
      // soil, sand, murram: fine speckle at two scales
      for (let k = 0; k < 4000; k++) { const x = r() * TILE, y = r() * TILE, s = r() < 0.9 ? 1.2 : 3; g.fillStyle = shade(0.7 + r() * 0.6, 0.6); wrap(x, y, (X, Y) => g.fillRect(X, Y, s, s)) }
      if (gd.id === 'ground.sand') for (let k = 0; k < 14; k++) { g.strokeStyle = shade(1.08, 0.35); g.lineWidth = 3; const y = r() * TILE; wrap(0, y, (X, Y) => { g.beginPath(); g.moveTo(X, Y); g.bezierCurveTo(X + 80, Y - 8, X + 170, Y + 8, X + TILE, Y); g.stroke() }) }
    }
    g.restore()
  })
  // measure each tile's real average so distant ground matches the near pattern
  GROUNDS.forEach((_, i) => {
    const d = g.getImageData((i % COLS) * TILE, Math.floor(i / COLS) * TILE, TILE, TILE).data
    let r = 0, gg = 0, b = 0, n = 0
    for (let k = 0; k < d.length; k += 4 * 7) { r += d[k]; gg += d[k + 1]; b += d[k + 2]; n++ }
    avg[i] = new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace)
  })
  atlas = new THREE.CanvasTexture(c)
  atlas.colorSpace = THREE.SRGBColorSpace
  atlas.anisotropy = 8
  return atlas
}

// ------------------------------------------------------------------ terrain mesh

export interface TerrainView {
  mesh: THREE.Mesh
  index: THREE.DataTexture
  /** refresh heights / paint after an edit; ground inside `under` (the building) never rises above its floor */
  update(t: Terrain, under?: { x0: number; y0: number; x1: number; y1: number } | null): void
  dispose(): void
}

/**
 * The ground. `X`/`Z` map plan metres to scene metres (the building is centred at 0).
 * Paint ids are read from a small nearest-filtered index texture; the fragment shader
 * blends the four nearest cells' tiles so painted edges look soft, not blocky.
 */
export function makeTerrain(t: Terrain, X: (v: number) => number, Z: (v: number) => number, under: { x0: number; y0: number; x1: number; y1: number } | null = null): TerrainView {
  const geo = new THREE.PlaneGeometry(t.size, t.size, t.n - 1, t.n - 1)
  geo.rotateX(-Math.PI / 2)
  const index = new THREE.DataTexture(new Uint8Array(t.m * t.m * 4), t.m, t.m, THREE.RGBAFormat)
  index.magFilter = index.minFilter = THREE.NearestFilter
  index.flipY = false
  const uniforms = {
    uIndex: { value: index },
    uAtlas: { value: groundAtlas() },
    uOrigin: { value: new THREE.Vector2() },
    uCell: { value: t.paintCell },
    uM: { value: t.m },
    uBase: { value: groundIndex(t.base) },
    uRepeat: { value: REPEAT },
    uGrid: { value: t.grid ? 1 : 0 },
    uAvg: { value: GROUNDS.map((_, i) => avg[i] ?? new THREE.Color(0.4, 0.5, 0.3)) },
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 })
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWXZ;
uniform sampler2D uIndex; uniform sampler2D uAtlas;
uniform vec2 uOrigin; uniform float uCell; uniform float uM; uniform float uBase; uniform float uRepeat; uniform float uGrid;
uniform vec3 uAvg[${GROUNDS.length}];
float gid(vec2 c) {
  c = clamp(c, vec2(0.0), vec2(uM - 1.0));
  float v = floor(texture2D(uIndex, (c + 0.5) / uM).r * 255.0 + 0.5);
  return v < 0.5 ? uBase : v;
}
float farMix;
vec3 tileCol(float id, vec2 uv, vec2 dx, vec2 dy) {
  float t = id - 1.0;
  vec3 flat_ = uAvg[int(clamp(t, 0.0, ${GROUNDS.length - 1}.0))];
  if (farMix > 0.999) return flat_;
  vec2 cell = vec2(mod(t, ${COLS}.0), floor(t / ${COLS}.0));
  vec2 a = (cell + 0.015 + fract(uv) * 0.97) / ${COLS}.0;
  vec3 near = textureGrad(uAtlas, vec2(a.x, 1.0 - a.y), dx * 0.97 / ${COLS}.0, -dy * 0.97 / ${COLS}.0).rgb;
  return mix(near, flat_, farMix);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `
vec2 pc = (vWXZ - uOrigin) / uCell - 0.5;
vec2 i0 = floor(pc); vec2 f = smoothstep(0.2, 0.8, fract(pc));
vec2 uv = vWXZ / uRepeat; vec2 ddx = dFdx(uv); vec2 ddy = dFdy(uv);
// where one pixel covers a big part of a tile, the pattern would only alias: use the average
farMix = smoothstep(0.22, 0.7, max(length(ddx), length(ddy)));
vec3 c00 = tileCol(gid(i0), uv, ddx, ddy), c10 = tileCol(gid(i0 + vec2(1, 0)), uv, ddx, ddy);
vec3 c01 = tileCol(gid(i0 + vec2(0, 1)), uv, ddx, ddy), c11 = tileCol(gid(i0 + vec2(1, 1)), uv, ddx, ddy);
vec3 gc = mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
// break up the tiling with soft low-frequency variation
gc *= 0.88 + 0.24 * vnoise(vWXZ * 0.12) * (0.6 + 0.4 * vnoise(vWXZ * 0.5));
if (uGrid > 0.5) { vec2 gl = abs(fract(vWXZ) - 0.5); float l = step(0.485, max(gl.x, gl.y)); gc = mix(gc, vec3(1.0), l * 0.35); }
diffuseColor.rgb *= gc;`)
  }
  mat.customProgramCacheKey = () => 'ramani-terrain'
  const mesh = new THREE.Mesh(geo, mat)
  mesh.receiveShadow = true
  mesh.name = 'terrain'

  const view: TerrainView = {
    mesh, index,
    update(tt: Terrain, under) {
      // heights: the plane is laid out row by row from the plot's top-left corner
      const h = decodeF32(tt.heights, tt.n * tt.n)
      const p = geo.attributes.position as THREE.BufferAttribute
      const u = under
      for (let j = 0; j < tt.n; j++)
        for (let i = 0; i < tt.n; i++) {
          const q = sampleXY(tt, i, j)
          let y = h[j * tt.n + i]
          if (u && q.x >= u.x0 - 0.5 && q.x <= u.x1 + 0.5 && q.y >= u.y0 - 0.5 && q.y <= u.y1 + 0.5) y = Math.min(y, 0)
          p.setXYZ(j * tt.n + i, X(q.x), y - 0.02, Z(q.y))
        }
      p.needsUpdate = true
      geo.computeVertexNormals()
      geo.computeBoundingSphere()
      geo.computeBoundingBox()
      const g = decodeU8(tt.paint, tt.m * tt.m)
      const d = index.image.data as Uint8Array
      for (let k = 0; k < g.length; k++) d[k * 4] = g[k]
      index.needsUpdate = true
      uniforms.uOrigin.value.set(X(tt.cx - tt.size / 2), Z(tt.cy - tt.size / 2))
      uniforms.uBase.value = groundIndex(tt.base)
      uniforms.uGrid.value = tt.grid ? 1 : 0
      mesh.visible = tt.visible
    },
    dispose() { geo.dispose(); mat.dispose(); index.dispose() },
  }
  view.update(t, under)
  return view
}

// ------------------------------------------------------------------ grass tufts

/** one tuft: a few crossed tapered blades, coloured dark at the root, light at the tip */
function tuftGeometry(tall: number) {
  const pos: number[] = [], col: number[] = []
  const r = rng(11)
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI + r() * 0.4
    const lean = (r() - 0.5) * 0.25
    const h = tall * (0.7 + r() * 0.5), w = 0.03
    const cx = Math.cos(a) * w, cz = Math.sin(a) * w
    const ox = (r() - 0.5) * 0.12, oz = (r() - 0.5) * 0.12
    pos.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + lean * h, h, oz + lean * h * 0.3)
    col.push(0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 1.15, 1.15, 1.15)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  // light grass from above rather than by its blade normals
  const n = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0)
  return g
}

export interface GrassView { group: THREE.Group; tick(t: number): void; dispose(): void; count: number }

/** tufts per square metre by quality (and 0 when dense grass is off) */
export const GRASS_DENSITY: Record<Quality, number> = { low: 0, medium: 10, high: 22 }
const MAX_TUFTS: Record<Quality, number> = { low: 0, medium: 40000, high: 120000 }

/**
 * Instanced tufts on every grass cell within `radius` m of the building (where the eye is).
 * One InstancedMesh per grass type; a little wind sway in the vertex shader.
 */
export function makeGrass(t: Terrain, q: Quality, X: (v: number) => number, Z: (v: number) => number, avoid: (x: number, y: number) => boolean, radius = 32): GrassView {
  const group = new THREE.Group()
  group.name = 'grass'
  const per = GRASS_DENSITY[q]
  const time = { value: 0 }
  const meshes: THREE.InstancedMesh[] = []
  let count = 0
  if (per > 0) {
    const h = decodeF32(t.heights, t.n * t.n)
    const paint = decodeU8(t.paint, t.m * t.m)
    const base = groundIndex(t.base)
    const ox = t.cx - t.size / 2, oy = t.cy - t.size / 2
    const byType = new Map<number, number[]>()
    const r = rng(7)
    const perCell = per * t.paintCell * t.paintCell
    for (let j = 0; j < t.m; j++)
      for (let i = 0; i < t.m; i++) {
        const id = paint[j * t.m + i] || base
        const gd = GROUNDS[id - 1]
        if (!gd?.grass) continue
        const cx = ox + (i + 0.5) * t.paintCell, cy = oy + (j + 0.5) * t.paintCell
        const dist = Math.hypot(cx - t.cx, cy - t.cy)
        if (dist > radius) continue
        // thin out toward the edge so there's no visible rim
        const fade = Math.min(1, Math.max(0, (radius - dist) / (radius * 0.35)))
        const want = perCell * fade
        let n = Math.floor(want) + (r() < want % 1 ? 1 : 0)
        if (gd.id === 'grass.cover') n = Math.ceil(n * 0.4)
        for (let k = 0; k < n; k++) {
          const x = cx + (r() - 0.5) * t.paintCell, y = cy + (r() - 0.5) * t.paintCell
          if (avoid(x, y)) continue
          if (!byType.has(id)) byType.set(id, [])
          byType.get(id)!.push(x, y)
        }
      }
    const total = [...byType.values()].reduce((a, v) => a + v.length / 2, 0)
    const keep = Math.min(1, MAX_TUFTS[q] / Math.max(1, total))
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    for (const [id, pts] of byType) {
      const gd = GROUNDS[id - 1]
      const tall = gd.id === 'grass.dry' ? 0.26 : gd.id === 'grass.tropical' ? 0.13 : gd.id === 'grass.dense' ? 0.1 : gd.id === 'grass.cover' ? 0.05 : 0.075
      const geo = tuftGeometry(tall)
      const mat = new THREE.MeshStandardMaterial({ color: gd.colour, roughness: 0.9, vertexColors: true, side: THREE.DoubleSide })
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float sway = sin(uTime * 1.7 + wp.x * 0.6 + wp.z * 0.4) * 0.05 + sin(uTime * 3.1 + wp.x * 1.7) * 0.02;
transformed.x += sway * position.y * 4.0; transformed.z += sway * position.y * 2.0;`)
      }
      mat.customProgramCacheKey = () => 'ramani-grass'
      const n = Math.floor((pts.length / 2) * keep)
      const im = new THREE.InstancedMesh(geo, mat, n)
      let k = 0
      for (let i = 0; i < pts.length / 2 && k < n; i++) {
        if (keep < 1 && r() > keep) continue
        const x = pts[i * 2], y = pts[i * 2 + 1]
        const gx = (x - ox) / t.cell, gy = (y - oy) / t.cell
        const ii = Math.min(t.n - 2, Math.max(0, Math.floor(gx))), jj = Math.min(t.n - 2, Math.max(0, Math.floor(gy)))
        const fx = gx - ii, fy = gy - jj
        const hy = (h[jj * t.n + ii] * (1 - fx) + h[jj * t.n + ii + 1] * fx) * (1 - fy) + (h[(jj + 1) * t.n + ii] * (1 - fx) + h[(jj + 1) * t.n + ii + 1] * fx) * fy
        qt.setFromAxisAngle(up, r() * Math.PI * 2)
        const sc = 0.7 + r() * 0.6
        s.set(sc, sc * (0.8 + r() * 0.5), sc)
        im.setMatrixAt(k++, m4.compose(p.set(X(x), hy - 0.02, Z(y)), qt, s))
      }
      im.count = k
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
      im.receiveShadow = true
      im.castShadow = false
      meshes.push(im)
      group.add(im)
      count += k
    }
  }
  return {
    group, count,
    tick(tt) { time.value = tt },
    dispose() { for (const m of meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose() } },
  }
}
