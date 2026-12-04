/**
 * The environment in 3D. Builds terrain, grass, placed objects, people, lines (roads,
 * walls…), planting zones and neighbouring houses from `project.environment`, and keeps
 * them in step with edits by rebuilding only what changed (each item has a signature).
 *
 * Everything lives in one group positioned so plan metres map straight to scene metres:
 * the viewer moves that group when the building's centre moves, nothing else.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { assetById, GROUNDS, groundIndex, type PersonClip } from './catalog'
import { lampGlass, makeHouse, makeObject, mat, partsOf, rng, swatch } from './builders'
import { makePerson, defaultLook, type Look, type Person } from './people'
import { makeGrass, makeTerrain, type GrassView, type TerrainView } from './terrain'
import { LAMP_LIGHTS } from './atmosphere'
import { fileState, onFileReady } from './files'
import { decodeF32, heightAt, neighbourPlace, type EnvLine, type EnvObject, type Environment, type Neighbour, type PlantingZone, type Rect } from './model'

interface Item { sig: string; obj: THREE.Object3D }
interface Walker { p: Person; o: EnvObject; phase: number; dir: number }

const PATH_LEN = 6
const WALK_SPEED = 1.25

export class EnvScene {
  readonly root = new THREE.Group()
  /** pickable things carry userData.env = { kind, id } */
  private objects = new Map<string, Item>()
  private lines = new Map<string, Item>()
  private zones = new Map<string, Item>()
  private houses = new Map<string, Item>()
  private people = new Map<string, Walker>()
  private terrain: TerrainView | null = null
  private terrainSig = ''
  private grass: GrassView | null = null
  private grassSig = ''
  private guides = new THREE.Group()
  /** plain ground beyond the terrain out to the horizon, so the plot has no edge */
  private far: THREE.Mesh = new THREE.Mesh(new THREE.RingGeometry(1, 1600, 64, 1), new THREE.MeshStandardMaterial({ color: '#5f8f3a', roughness: 1 }) as THREE.Material)
  private lamps = new THREE.Group()
  private heights: Float32Array | null = null
  private env: Environment | null = null
  private building: Rect | null = null
  private lampLevel = 0
  private frustum = new THREE.Frustum()
  private m4 = new THREE.Matrix4()
  private sphere = new THREE.Sphere(new THREE.Vector3(), 1.3)
  private clock = 0
  /** while a brush stroke is in progress, grass waits until the stroke ends */
  deferGrass = false
  /** people animated in the last frame (for tests and the perf readout) */
  animated = 0
  showGuides = false

  constructor() {
    this.root.name = 'environment'
    this.guides.name = 'guides'
    this.lamps.name = 'lamps'
    this.far.rotation.x = -Math.PI / 2
    this.far.receiveShadow = true
    this.far.name = 'far-ground'
    this.root.add(this.guides, this.lamps, this.far)
    // a model file arriving swaps its placeholders for the real thing
    this.offFile = onFileReady(() => { if (this.env) this.sync(this.env, this.building) })
  }

  private offFile: () => void

  /** ground height at a plan point: the terrain, or the floor inside the building */
  groundAt(x: number, y: number): number {
    const b = this.building
    if (b && x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return 0.03
    if (!this.env || !this.heights) return 0
    return heightAt(this.env.terrain, x, y, this.heights)
  }

  /**
   * Bring the 3D in line with the environment. `building` is the walls' bounding box
   * (plan m), used to keep grass out of the house and put indoor people on the floor.
   */
  sync(env: Environment, building: Rect | null) {
    this.env = env
    this.building = building
    this.root.visible = env.settings.visible
    const t = env.terrain
    const tSig = `${t.heights.length}|${hash(t.heights)}|${hash(t.paint)}|${t.base}|${t.grid}|${t.visible}|${t.cx}|${t.cy}|${t.size}|${building ? Object.values(building).join(',') : ''}`
    if (tSig !== this.terrainSig) {
      this.heights = decodeF32(t.heights, t.n * t.n)
      if (!this.terrain || this.terrain.mesh.geometry.attributes.position.count !== t.n * t.n) {
        if (this.terrain) { this.root.remove(this.terrain.mesh); this.terrain.dispose() }
        this.terrain = makeTerrain(t, (v) => v, (v) => v, building)
        this.terrain.mesh.userData.env = { kind: 'terrain', id: 'terrain' }
        this.root.add(this.terrain.mesh)
      } else this.terrain.update(t, building)
      this.terrainSig = tSig
      // the horizon ground starts under the terrain's edge, at its lowest edge height
      const h = this.heights
      let lo = 0
      for (let i = 0; i < t.n; i++) lo = Math.min(lo, h[i], h[(t.n - 1) * t.n + i], h[i * t.n], h[i * t.n + t.n - 1])
      this.far.geometry.dispose()
      this.far.geometry = new THREE.RingGeometry(t.size * 0.5, 1600, 64, 1)
      this.far.position.set(t.cx, lo - 0.06, t.cy)
      // same material as the terrain: outside the grid it reads the edge cells, so it blends in
      if (this.far.material !== this.terrain!.mesh.material) { (this.far.material as THREE.Material).dispose(); this.far.material = this.terrain!.mesh.material }
      this.far.visible = t.visible
    }
    // grass depends on paint, heights, quality, density and what covers the ground
    const q = env.settings.denseGrass ? env.settings.quality : 'low'
    const covers = env.lines.filter((l) => l.visible && (l.kind === 'road' || l.kind === 'driveway' || l.kind === 'path')).map((l) => `${l.width}:${l.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(';')}`).join('|')
    const pools = env.objects.filter((o) => o.asset === 'outdoor.pool' || o.asset === 'plant.flowerbed').map((o) => `${o.x.toFixed(1)},${o.y.toFixed(1)},${o.rot.toFixed(2)},${o.scale.join(',')}`).join('|')
    const gSig = `${this.terrainSig}|${q}|${t.visible}|${covers}|${pools}|${building ? Object.values(building).map((v) => v.toFixed(1)).join(',') : ''}`
    if (gSig !== this.grassSig && !this.deferGrass) {
      if (this.grass) { this.root.remove(this.grass.group); this.grass.dispose() }
      this.grass = t.visible ? makeGrass(t, q, (v) => v, (v) => v, (x, y) => this.covered(x, y)) : null
      if (this.grass) this.root.add(this.grass.group)
      this.grassSig = gSig
    }
    this.syncList(this.objects, env.objects, (o) => JSON.stringify(o) + this.groundSig(o.x, o.y) + this.fileSig(o.asset), (o) => this.makeObj(o), (id) => this.people.delete(id))
    this.syncList(this.lines, env.lines, (l) => JSON.stringify(l) + this.terrainSig, (l) => this.makeLine(l))
    this.syncList(this.zones, env.zones, (z) => JSON.stringify(z) + this.terrainSig, (z) => this.makeZone(z))
    this.syncList(this.houses, env.neighbours, (n) => JSON.stringify(n) + JSON.stringify(env.settings.plot) + JSON.stringify(env.settings.front) + this.terrainSig, (n) => this.makeHouse(n))
    this.drawGuides()
    this.placeLamps()
  }

  /** ground under roads, paths, pools, beds and the building: no grass there */
  private covered(x: number, y: number) {
    const b = this.building
    if (b && x > b.x0 - 0.8 && x < b.x1 + 0.8 && y > b.y0 - 0.8 && y < b.y1 + 0.8) return true
    const e = this.env!
    for (const l of e.lines) {
      if (!l.visible || (l.kind !== 'road' && l.kind !== 'driveway' && l.kind !== 'path')) continue
      for (let i = 0; i < l.points.length - 1; i++) if (segDist(x, y, l.points[i], l.points[i + 1]) < l.width / 2 + 0.15) return true
    }
    for (const o of e.objects) {
      if (o.asset !== 'outdoor.pool' && o.asset !== 'plant.flowerbed') continue
      const d = assetById(o.asset)!.dims
      const c = Math.cos(-o.rot), s = Math.sin(-o.rot)
      const dx = x - o.x, dy = y - o.y
      const u = dx * c - dy * s, v = dx * s + dy * c
      if (Math.abs(u) < (d[0] * o.scale[0]) / 2 + 0.5 && Math.abs(v) < (d[1] * o.scale[2]) / 2 + 0.5) return true
    }
    return false
  }

  private groundSig(x: number, y: number) { return this.groundAt(x, y).toFixed(3) }

  /** objects from model files rebuild when their file has loaded */
  private fileSig(asset: string) {
    const f = assetById(asset)?.file
    return f ? `|${fileState(f)}` : ''
  }

  private syncList<T extends { id: string }>(map: Map<string, Item>, list: T[], sig: (v: T) => string, make: (v: T) => THREE.Object3D, gone?: (id: string) => void) {
    const ids = new Set(list.map((v) => v.id))
    for (const [id, it] of map) if (!ids.has(id)) { this.root.remove(it.obj); disposeOwned(it.obj); map.delete(id); gone?.(id) }
    for (const v of list) {
      const s = sig(v)
      const old = map.get(v.id)
      if (old && old.sig === s) continue
      if (old) { this.root.remove(old.obj); disposeOwned(old.obj); gone?.(v.id) }
      const obj = make(v)
      this.root.add(obj)
      map.set(v.id, { sig: s, obj })
    }
  }

  // ------------------------------------------------------------------ builders

  private makeObj(o: EnvObject): THREE.Object3D {
    let obj: THREE.Object3D
    if (o.category === 'person') {
      const look = { ...defaultLook(o.asset, hashNum(o.id)), ...(o.look ?? {}) } as Look
      const clip = (o.anim?.clip ?? 'idle') as PersonClip
      const p = makePerson(o.asset, look, clip, o.anim?.speed ?? 1)
      obj = p.root
      this.people.set(o.id, { p, o, phase: 0, dir: 1 })
      obj.scale.setScalar(o.scale[1])
    } else {
      obj = makeObject(o.asset, o.material)
      obj.scale.set(...o.scale)
    }
    obj.position.set(o.x, this.groundAt(o.x, o.y) + o.lift, o.y)
    obj.rotation.y = o.rot
    obj.visible = o.visible
    obj.userData.env = { kind: 'object', id: o.id }
    obj.name = o.name
    return obj
  }

  /** points every ~1 m along a polyline, with terrain heights */
  private along(pts: { x: number; y: number }[], step = 1) {
    const out: THREE.Vector3[] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1]
      const L = Math.hypot(b.x - a.x, b.y - a.y)
      const n = Math.max(1, Math.ceil(L / step))
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n, y = a.y + ((b.y - a.y) * k) / n
        out.push(new THREE.Vector3(x, this.groundAt(x, y), y))
      }
    }
    return out
  }

  private makeLine(l: EnvLine): THREE.Object3D {
    const g = new THREE.Group()
    g.name = l.name
    g.visible = l.visible
    g.userData.env = { kind: 'line', id: l.id }
    const pts = this.along(l.points)
    if (pts.length < 2) return g
    if (l.kind === 'road' || l.kind === 'driveway' || l.kind === 'path') {
      const lift = l.kind === 'road' ? 0.035 : l.kind === 'driveway' ? 0.03 : 0.025
      const m = l.material === 'stepping' ? swatch('stone.light') : swatch(l.material)
      if (l.material === 'stepping') {
        // separate stones every 0.7 m
        const gs: THREE.BufferGeometry[] = []
        const r = rng(hashNum(l.id))
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1]
          const L = a.distanceTo(b)
          for (let s = 0.35; s < L; s += 0.7) {
            const p = a.clone().lerp(b, s / L)
            const st = new THREE.CylinderGeometry(l.width * 0.38, l.width * 0.4, 0.05, 9)
            st.scale(1, 1, 0.75 + r() * 0.2)
            st.rotateY(r() * 3)
            st.translate(p.x, p.y + 0.02, p.z)
            gs.push(st)
          }
        }
        if (gs.length) g.add(shadowed(new THREE.Mesh(mergeGeometries(gs)!, m), false))
        return g
      }
      g.add(shadowed(new THREE.Mesh(ribbon(pts, l.width, lift), polyOff(m)), false))
      if (l.kind === 'road') {
        // kerbs and a dashed centre line
        const kerb = swatch('concrete')
        for (const side of [-1, 1]) g.add(shadowed(new THREE.Mesh(ribbon(pts, 0.22, lift + 0.09, side * (l.width / 2 + 0.11)), kerb), true))
        g.add(shadowed(new THREE.Mesh(ribbon(pts, 0.12, lift + 0.004, 0, 1.6, 1.3), polyOff(mat('road-line', '#f2f0e8', 0.6))), false))
      }
      return g
    }
    // standing lines: walls, fences, hedges
    const gs: THREE.BufferGeometry[] = []
    const cap: THREE.BufferGeometry[] = []
    for (let i = 0; i < l.points.length - 1; i++) {
      const a = l.points[i], b = l.points[i + 1]
      const L = Math.hypot(b.x - a.x, b.y - a.y)
      if (L < 0.05) continue
      const ang = Math.atan2(b.y - a.y, b.x - a.x)
      const steps = Math.max(1, Math.ceil(L / (l.kind === 'fence' ? 2 : 2.5)))
      for (let k = 0; k < steps; k++) {
        const s0 = (k / steps) * L, s1 = ((k + 1) / steps) * L, sm = (s0 + s1) / 2
        const x = a.x + Math.cos(ang) * sm, y = a.y + Math.sin(ang) * sm
        const ys = [this.groundAt(a.x + Math.cos(ang) * s0, a.y + Math.sin(ang) * s0), this.groundAt(a.x + Math.cos(ang) * s1, a.y + Math.sin(ang) * s1)]
        const base = Math.min(...ys) - 0.25, top = Math.max(...ys) + l.height
        const seg = s1 - s0
        const put = (geo: THREE.BufferGeometry, cy: number) => { geo.rotateY(-ang); geo.translate(x, cy, y); return geo }
        if (l.kind === 'wall') {
          gs.push(put(new THREE.BoxGeometry(seg + 0.01, top - base, l.width), (top + base) / 2))
          cap.push(put(new THREE.BoxGeometry(seg + 0.02, 0.06, l.width + 0.06), top + 0.03))
        } else if (l.kind === 'hedge') {
          const h = new THREE.BoxGeometry(seg + 0.1, l.height, l.width, 3, 2, 1)
          gs.push(put(h, Math.max(...ys) + l.height / 2 - 0.05))
        } else {
          // fence: a post at the start of each bay, two rails, pickets
          const metal = l.material.startsWith('metal')
          gs.push(put(new THREE.BoxGeometry(0.08, l.height + 0.25, 0.08).translate(-seg / 2, 0, 0), Math.max(...ys) + (l.height - 0.25) / 2))
          for (const ry of [0.2, l.height - 0.15]) gs.push(put(new THREE.BoxGeometry(seg, 0.05, 0.04), Math.max(...ys) + ry))
          const gap = metal ? 0.13 : 0.16
          for (let px = -seg / 2 + gap; px < seg / 2 - 0.02; px += gap)
            gs.push(put(new THREE.BoxGeometry(metal ? 0.02 : 0.09, l.height - 0.1, metal ? 0.02 : 0.02).translate(px, 0, 0), Math.max(...ys) + l.height / 2))
        }
      }
    }
    const material = l.kind === 'hedge' ? mat('hedge', l.material === 'leaf.green' ? '#4f7f34' : '#2f5a28', 0.85) : swatch(l.material)
    if (gs.length) g.add(shadowed(new THREE.Mesh(mergeGeometries(gs.map((x) => x.index ? x.toNonIndexed() : x))!, material), true))
    if (cap.length) g.add(shadowed(new THREE.Mesh(mergeGeometries(cap)!, swatch('stone.light')), true))
    return g
  }

  /** a planting zone: one InstancedMesh per part of the plant, on a jittered grid */
  private makeZone(z: PlantingZone): THREE.Object3D {
    const g = new THREE.Group()
    g.name = z.name
    g.visible = z.visible
    g.userData.env = { kind: 'zone', id: z.id }
    const r = rng(hashNum(z.id))
    const pts: THREE.Vector3[] = []
    const sp = Math.max(0.3, z.spacing)
    const c = Math.cos(z.rot), s = Math.sin(z.rot)
    for (let u = -z.w / 2 + sp / 2; u <= z.w / 2; u += sp)
      for (let v = -z.h / 2 + sp / 2; v <= z.h / 2; v += sp) {
        const uu = u + (r() - 0.5) * sp * 0.4, vv = v + (r() - 0.5) * sp * 0.4
        const x = z.x + uu * c - vv * s, y = z.y + uu * s + vv * c
        pts.push(new THREE.Vector3(x, this.groundAt(x, y), y))
      }
    const parts = partsOf(z.asset, null, pts.length > 60 ? 'low' : 'high')
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    const mats = pts.map((p) => {
      const k = 0.8 + r() * 0.4
      return m.compose(p, q.setFromAxisAngle(up, r() * Math.PI * 2), sc.set(k, k, k)).clone()
    })
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, pts.length)
      mats.forEach((mm, i) => im.setMatrixAt(i, mm))
      im.castShadow = part.shadow
      im.receiveShadow = true
      im.userData.env = { kind: 'zone', id: z.id }
      im.userData.shared = true
      im.computeBoundingSphere()
      g.add(im)
    }
    // soil under the bed
    const soil = new THREE.Mesh(new THREE.PlaneGeometry(z.w, z.h), polyOff(mat('zone-soil', '#4f3626', 1)))
    soil.rotation.set(-Math.PI / 2, 0, -z.rot)
    soil.position.set(z.x, this.groundAt(z.x, z.y) + 0.02, z.y)
    soil.receiveShadow = true
    soil.userData.env = { kind: 'zone', id: z.id }
    g.add(soil)
    return g
  }

  private makeHouse(n: Neighbour): THREE.Object3D {
    const e = this.env!
    const p = neighbourPlace(e.settings, n)
    const roofColour = n.roofColour
    const h = makeHouse(n.style, p.w, p.d, p.storeys, n.roof, n.colour, roofColour)
    const f = e.settings.front
    h.position.set(p.centre.x, this.groundAt(p.centre.x, p.centre.y), p.centre.y)
    h.rotation.y = Math.atan2(f.x, f.y) + n.rot
    h.visible = n.visible
    h.name = `Neighbour (${n.slot})`
    h.userData.env = { kind: 'neighbour', id: n.id }
    h.traverse((o) => { o.userData.env = { kind: 'neighbour', id: n.id } })
    return h
  }

  /** dashed plot outlines: the main plot (red) and each neighbour's plot */
  private drawGuides() {
    this.guides.children.forEach((c) => { const l = c as THREE.Line; l.geometry.dispose(); (l.material as THREE.Material).dispose() })
    this.guides.clear()
    this.guides.visible = this.showGuides
    const e = this.env!
    const rect = (r: Rect, colour: string) => {
      const pts = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1], [r.x0, r.y0]].map(([x, y]) => new THREE.Vector3(x, this.groundAt(x, y) + 0.08, y))
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: colour, dashSize: 0.8, gapSize: 0.5, depthTest: false, transparent: true }))
      line.computeLineDistances()
      line.renderOrder = 10
      this.guides.add(line)
    }
    rect(e.settings.plot, '#e10600')
    for (const n of e.neighbours) if (n.visible) rect(neighbourPlace(e.settings, n).plot, '#ffffff')
  }

  /** lamps: glow at dusk/night, and the nearest few light the ground */
  private placeLamps() {
    this.lamps.children.forEach((c) => (c as THREE.PointLight).dispose())
    this.lamps.clear()
    const e = this.env!
    const lit = e.objects.filter((o) => o.visible && o.category === 'light')
    const max = this.lampLevel > 0 ? LAMP_LIGHTS[e.settings.quality] : 0
    const c = { x: (e.settings.plot.x0 + e.settings.plot.x1) / 2, y: (e.settings.plot.y0 + e.settings.plot.y1) / 2 }
    lit.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))
    for (const o of lit.slice(0, max)) {
      const h = o.asset === 'light.post' ? 3.1 : o.asset === 'light.spot' ? 0.3 : o.asset === 'outdoor.lantern' ? 0.9 : 0.7
      const L = new THREE.PointLight(o.asset === 'light.spot' ? '#ffe2b0' : '#ffd08a', (o.asset === 'light.post' ? 14 : 4) * this.lampLevel, o.asset === 'light.post' ? 14 : 6, 2)
      L.position.set(o.x, this.groundAt(o.x, o.y) + h, o.y)
      this.lamps.add(L)
    }
    ;(lampGlass() as THREE.MeshStandardMaterial).emissiveIntensity = this.lampLevel * 3
  }

  setLampLevel(v: number) {
    if (v === this.lampLevel) return
    this.lampLevel = v
    if (this.env) this.placeLamps()
  }

  setGuides(on: boolean) { this.showGuides = on; this.guides.visible = on }

  /** the 3D object for an id (for selection boxes and the transform gizmo) */
  objectOf(kind: string, id: string): THREE.Object3D | null {
    const m = kind === 'object' ? this.objects : kind === 'line' ? this.lines : kind === 'zone' ? this.zones : kind === 'neighbour' ? this.houses : null
    return m?.get(id)?.obj ?? null
  }

  /** everything the pointer can pick */
  pickables(): THREE.Object3D[] {
    return [...this.objects.values(), ...this.lines.values(), ...this.zones.values(), ...this.houses.values()].map((i) => i.obj).filter((o) => o.visible)
  }

  // ------------------------------------------------------------------ per frame

  /**
   * Animate people the camera can see (and only those): mixers off-screen or beyond 80 m
   * don't run. Walkers pace back and forth along their facing.
   */
  tick(dt: number, camera: THREE.Camera, worldOffset: THREE.Vector3) {
    this.clock += dt
    this.grass?.tick(this.clock)
    this.animated = 0
    if (!this.root.visible || !this.env) return
    const animate = this.env.settings.animatePeople && this.env.settings.quality !== 'low'
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const cam = camera.position
    for (const w of this.people.values()) {
      const obj = w.p.root
      if (!obj.visible || !animate) continue
      this.sphere.center.set(obj.position.x + worldOffset.x, obj.position.y + 0.9 + worldOffset.y, obj.position.z + worldOffset.z)
      if (this.sphere.center.distanceTo(cam) > 80 || !this.frustum.intersectsSphere(this.sphere)) continue
      const sp = w.o.anim?.speed ?? 1
      w.p.mixer.update(dt)
      this.animated++
      if (w.p.clip === 'walk') {
        // pace PATH_LEN m along the facing, turning at each end
        w.phase += dt * sp * WALK_SPEED
        const u = w.phase % (2 * PATH_LEN)
        const fwd = u < PATH_LEN
        const s = fwd ? u - PATH_LEN / 2 : PATH_LEN / 2 - (u - PATH_LEN)
        const dx = Math.sin(w.o.rot), dz = Math.cos(w.o.rot)
        const x = w.o.x + dx * s, y = w.o.y + dz * s
        obj.position.set(x, this.groundAt(x, y) + w.o.lift, y)
        obj.rotation.y = w.o.rot + (fwd ? 0 : Math.PI)
      }
    }
  }

  /**
   * Ready the environment for glTF export: the terrain's blended shader can't be exported,
   * so it goes out in its base ground colour; guides and lamp lights stay out.
   * Returns a function that puts everything back.
   */
  exportPrep(): () => void {
    const m = this.terrain?.mesh.material as THREE.MeshStandardMaterial | undefined
    const before = m?.color.clone()
    const base = this.env ? GROUNDS[groundIndex(this.env.terrain.base) - 1] : undefined
    if (m && base) m.color.set(base.colour)
    const g = this.guides.visible, l = this.lamps.visible
    this.guides.visible = false
    this.lamps.visible = false
    return () => {
      if (m && before) m.color.copy(before)
      this.guides.visible = g
      this.lamps.visible = l
    }
  }

  /** people counts for the perf readout and tests */
  stats() {
    let inst = 0
    this.root.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) inst += (o as THREE.InstancedMesh).count })
    return { objects: this.objects.size, people: this.people.size, animated: this.animated, lines: this.lines.size, zones: this.zones.size, neighbours: this.houses.size, grass: this.grass?.count ?? 0, instances: inst }
  }

  dispose() {
    this.offFile()
    for (const m of [this.objects, this.lines, this.zones, this.houses]) { for (const it of m.values()) disposeOwned(it.obj); m.clear() }
    this.people.clear()
    this.terrain?.dispose()
    this.grass?.dispose()
    this.far.geometry.dispose()
    this.root.clear()
  }
}

// ------------------------------------------------------------------ helpers

/** a flat strip along points (y follows them), `width` wide, offset sideways by `off`; dashed if `dash` */
function ribbon(pts: THREE.Vector3[], width: number, lift: number, off = 0, dash = 0, gap = 0) {
  const pos: number[] = [], idx: number[] = []
  const quad = (a: THREE.Vector3, b: THREE.Vector3, na: THREE.Vector2, nb: THREE.Vector2) => {
    const i = pos.length / 3
    for (const [p, n] of [[a, na], [b, nb]] as const)
      pos.push(p.x + n.x * (off - width / 2), p.y + lift, p.z + n.y * (off - width / 2), p.x + n.x * (off + width / 2), p.y + lift, p.z + n.y * (off + width / 2))
    idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
  }
  const normalAt = (i: number) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
    const d = new THREE.Vector2(b.x - a.x, b.z - a.z).normalize()
    return new THREE.Vector2(-d.y, d.x)
  }
  if (!dash) {
    for (let i = 0; i < pts.length - 1; i++) quad(pts[i], pts[i + 1], normalAt(i), normalAt(i + 1))
  } else {
    let acc = 0
    for (let i = 0; i < pts.length - 1; i++) {
      const L = pts[i].distanceTo(pts[i + 1])
      const n = normalAt(i)
      for (let s = 0; s < L; s += 0.1) {
        const on = (acc + s) % (dash + gap) < dash
        if (on) quad(pts[i].clone().lerp(pts[i + 1], s / L), pts[i].clone().lerp(pts[i + 1], Math.min(1, (s + 0.1) / L)), n, n)
      }
      acc += L
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  // face up whatever the winding
  const nn = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < nn.count; i++) if (nn.getY(i) < 0) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i))
  return g
}

function polyOff(m: THREE.Material) {
  const c = m.clone()
  c.polygonOffset = true
  c.polygonOffsetFactor = -2
  c.polygonOffsetUnits = -2
  c.side = THREE.DoubleSide
  c.userData.owned = true
  return c
}

const shadowed = (m: THREE.Mesh, cast: boolean) => { m.castShadow = cast; m.receiveShadow = true; m.userData.owned = true; return m }

/** dispose geometry/materials this scene made for one item (not the shared asset cache) */
function disposeOwned(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh
    if (!m.isMesh || m.userData.shared) return
    if (m.userData.owned) m.geometry.dispose()
    const mt = m.material as THREE.Material
    if (mt?.userData?.owned) mt.dispose()
    if ((m as unknown as THREE.InstancedMesh).isInstancedMesh) (m as unknown as THREE.InstancedMesh).dispose()
  })
  // houses: their geometry is unique to them
  if (o.userData.env?.kind === 'neighbour') o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) m.geometry.dispose() })
}

function segDist(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x, dy = b.y - a.y
  const L2 = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2))
  return Math.hypot(x - a.x - dx * t, y - a.y - dy * t)
}

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36) + s.length
}
const hashNum = (s: string) => parseInt(hash(s).slice(0, 6), 36) || 1
