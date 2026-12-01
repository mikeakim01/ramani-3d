import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { Project, Room, RoomType } from './types'
import { DEFAULTS, len } from './types'

export interface BuildOptions {
  furniture: boolean
  roof: boolean
  underlay: boolean
  labels: boolean
  /** main entrance, with the outward normal in plan pixels */
  entrance?: { wallId: string; openingId: string; out: { x: number; y: number } } | null
}

interface Solid { cx: number; cz: number; hl: number; ht: number; c: number; s: number }

const EYE = 1.6
const R = 0.22

/** The 3D model, generated from the plan model on every change. */
export class Viewer {
  readonly el: HTMLElement
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000)
  private controls: OrbitControls
  private model = new THREE.Group()
  private sun: THREE.DirectionalLight
  private ground: THREE.Mesh
  private labelsEl: HTMLDivElement
  private labelData: { el: HTMLDivElement; p: THREE.Vector3 }[] = []
  private solids: Solid[] = []
  private center = new THREE.Vector3()
  private span = 10
  private spawn = new THREE.Vector3()
  private yaw = 0
  private pitch = 0
  private keys = new Set<string>()
  readonly walkInput = { f: 0, b: 0, l: 0, r: 0, tl: 0, tr: 0 }
  mode: 'orbit' | 'walk' = 'orbit'
  onModeChange?: (m: 'orbit' | 'walk') => void
  private mats = makeMaterials()
  private underlayTex: THREE.Texture | null = null
  private underlaySrc = ''
  private raf = 0
  private last = performance.now()
  private front = new THREE.Vector3(0.45, 0, 1).normalize()
  private spawnYaw: number | null = null
  /** slow showroom spin while nobody touches the model */
  turntable = true
  private lastTouch = 0

  constructor(el: HTMLElement) {
    this.el = el
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setClearColor(0x000000, 0)
    el.appendChild(this.renderer.domElement)
    this.labelsEl = document.createElement('div')
    this.labelsEl.className = 'v-labels'
    el.appendChild(this.labelsEl)

    const pm = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.55
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2a2a, 0.85))
    this.sun = new THREE.DirectionalLight(0xfff3e2, 2.2)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.02
    this.scene.add(this.sun, this.sun.target)
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.34, metalness: 0.1 }))
    this.ground.rotation.x = -Math.PI / 2
    this.ground.position.y = -0.16
    this.ground.receiveShadow = true
    this.scene.add(this.ground, this.model)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.screenSpacePanning = true
    this.controls.autoRotateSpeed = 0.55
    this.controls.addEventListener('start', () => { this.lastTouch = performance.now(); this.controls.autoRotate = false })
    this.controls.addEventListener('end', () => { this.lastTouch = performance.now() })

    this.bindWalk()
    new ResizeObserver(() => this.resize()).observe(el)
    this.resize()
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      if (document.hidden) return
      this.tick()
    }
    loop()
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** Rebuild the model. Keeps the camera unless `frame` is set. */
  build(p: Project, rooms: Room[], o: BuildOptions, frame = false) {
    disposeGroup(this.model)
    this.model.clear()
    this.labelsEl.textContent = ''
    this.labelData = []
    this.solids = []
    if (!p.walls.length) return
    const s = p.scale
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
    for (const w of p.walls) for (const q of [w.a, w.b]) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
    const X = (px: number) => (px - cx) * s
    const Z = (py: number) => (py - cy) * s
    const H = p.wallHeight
    const sizeX = (x1 - x0) * s, sizeZ = (y1 - y0) * s
    this.span = Math.max(sizeX, sizeZ, 4)

    const wallG: THREE.BufferGeometry[] = []
    const capG: THREE.BufferGeometry[] = []
    const frameG: THREE.BufferGeometry[] = []
    const glassG: THREE.BufferGeometry[] = []
    const doorG: THREE.BufferGeometry[] = []
    const mainDoorG: THREE.BufferGeometry[] = []
    const entryG: THREE.BufferGeometry[] = []
    const canopyG: THREE.BufferGeometry[] = []
    const glowG: THREE.BufferGeometry[] = []
    const matG: THREE.BufferGeometry[] = []
    let entranceLabel: THREE.Vector3 | null = null
    this.spawnYaw = null
    this.front.set(0.45, 0, 1).normalize()

    for (const w of p.walls) {
      const L = len(w) * s
      if (L < 0.05) continue
      const t = Math.max(0.08, w.t * s)
      const ax = X(w.a.x), az = Z(w.a.y)
      const th = Math.atan2(Z(w.b.y) - az, X(w.b.x) - ax)
      const c = Math.cos(th), sn = Math.sin(th)
      const at = (u: number, v = 0) => ({ x: ax + c * u - sn * v, z: az + sn * u + c * v })
      const piece = (u0: number, u1: number, yA: number, yB: number, block: boolean) => {
        if (u1 - u0 < 0.01 || yB - yA < 0.01) return
        const m = at((u0 + u1) / 2)
        wallG.push(box(u1 - u0, yB - yA, t, m.x, (yA + yB) / 2, m.z, -th))
        if (yB >= H - 0.001) capG.push(box(u1 - u0, 0.012, t + 0.004, m.x, H + 0.006, m.z, -th))
        if (block) this.solids.push({ cx: m.x, cz: m.z, hl: (u1 - u0) / 2, ht: t / 2, c, s: sn })
      }
      const ops = [...w.openings].map((op) => ({ ...op, u0: Math.max(0, op.at * s - (op.w * s) / 2), u1: Math.min(L, op.at * s + (op.w * s) / 2) })).sort((a, b) => a.u0 - b.u0)
      let u = 0
      for (const op of ops) {
        piece(u, op.u0, 0, H, true)
        const head = Math.min(H - 0.05, DEFAULTS.head)
        piece(op.u0, op.u1, head, H, false)
        const wdt = op.u1 - op.u0
        if (op.kind === 'window') {
          const sill = DEFAULTS.sill
          piece(op.u0, op.u1, 0, sill, true)
          const m = at((op.u0 + op.u1) / 2)
          glassG.push(box(wdt - 0.06, head - sill - 0.06, 0.02, m.x, (sill + head) / 2, m.z, -th))
          frameG.push(box(wdt, 0.05, t + 0.04, m.x, sill + 0.025, m.z, -th))
          frameG.push(box(wdt, 0.04, t * 0.6, m.x, head - 0.02, m.z, -th))
          for (const e of [op.u0 + 0.02, op.u1 - 0.02]) { const q = at(e); frameG.push(box(0.04, head - sill, t * 0.6, q.x, (sill + head) / 2, q.z, -th)) }
          if (wdt > 1.3) frameG.push(box(0.035, head - sill, 0.05, m.x, (sill + head) / 2, m.z, -th))
        } else if (o.entrance?.openingId === op.id) {
          // main entrance: dark leaf, landing, canopy with a red light line
          const outSign = o.entrance.out.x * -sn + o.entrance.out.y * c >= 0 ? 1 : -1
          const m = at((op.u0 + op.u1) / 2)
          const leafW = wdt - 0.05
          const a = th - outSign * (70 * Math.PI) / 180
          const hinge = at(op.u0 + 0.025, -outSign * (t / 2 - 0.02))
          const g = new THREE.BoxGeometry(leafW, head - 0.02, 0.05)
          g.translate(leafW / 2, (head - 0.02) / 2, 0)
          g.applyMatrix4(new THREE.Matrix4().makeRotationY(-a))
          g.translate(hinge.x, 0.01, hinge.z)
          mainDoorG.push(g)
          for (const e of [op.u0 + 0.02, op.u1 - 0.02]) { const q = at(e); frameG.push(box(0.05, head, t + 0.03, q.x, head / 2, q.z, -th)) }
          const land = at((op.u0 + op.u1) / 2, outSign * (t / 2 + 0.65))
          entryG.push(box(wdt + 0.8, 0.12, 1.3, land.x, 0.06, land.z, -th))
          const can = at((op.u0 + op.u1) / 2, outSign * (t / 2 + 0.6))
          canopyG.push(box(wdt + 1.0, 0.09, 1.2, can.x, head + 0.38, can.z, -th))
          const edge = at((op.u0 + op.u1) / 2, outSign * (t / 2 + 1.19))
          glowG.push(box(wdt + 1.0, 0.025, 0.025, edge.x, head + 0.33, edge.z, -th))
          const mat = at((op.u0 + op.u1) / 2, outSign * (t / 2 + 0.45))
          matG.push(box(Math.min(1.2, wdt), 0.015, 0.6, mat.x, 0.127, mat.z, -th))
          const spot = at((op.u0 + op.u1) / 2, outSign * (t / 2 + 2.6))
          this.spawn.set(spot.x, EYE, spot.z)
          this.spawnYaw = Math.atan2(-(m.x - spot.x), -(m.z - spot.z))
          this.front.set(spot.x - m.x, 0, spot.z - m.z).normalize()
          const lab = at((op.u0 + op.u1) / 2, outSign * (t / 2 + 1.6))
          entranceLabel = new THREE.Vector3(lab.x, 0.9, lab.z)
        } else if (wdt <= 1.25) {
          // door leaf, hinged at u0 and swung open 75°
          const leafW = wdt - 0.05
          const a = th + (75 * Math.PI) / 180
          const hinge = at(op.u0 + 0.025, t / 2 - 0.02)
          const g = new THREE.BoxGeometry(leafW, head - 0.02, 0.04)
          g.translate(leafW / 2, (head - 0.02) / 2, 0)
          g.applyMatrix4(new THREE.Matrix4().makeRotationY(-a))
          g.translate(hinge.x, 0.01, hinge.z)
          doorG.push(g)
          for (const e of [op.u0 + 0.02, op.u1 - 0.02]) { const q = at(e); frameG.push(box(0.04, head, t + 0.02, q.x, head / 2, q.z, -th)) }
        }
        u = op.u1
      }
      piece(u, L, 0, H, true)
    }
    const add = (gs: THREE.BufferGeometry[], m: THREE.Material, cast = true) => {
      if (!gs.length) return
      const mesh = new THREE.Mesh(mergeGeometries(gs), m)
      mesh.castShadow = cast
      mesh.receiveShadow = true
      this.model.add(mesh)
      gs.forEach((g) => g.dispose())
    }
    add(wallG, this.mats.wall)
    add(capG, this.mats.cap)
    add(frameG, this.mats.frame)
    add(doorG, this.mats.door)
    add(glassG, this.mats.glass, false)
    add(mainDoorG, this.mats.mainDoor)
    add(entryG, this.mats.slab)
    add(canopyG, this.mats.cap)
    add(glowG, this.mats.glow, false)
    add(matG, this.mats.dark, false)

    // slab under everything
    const slab = new THREE.Mesh(new THREE.BoxGeometry(sizeX + 1.6, 0.15, sizeZ + 1.6), this.mats.slab)
    slab.position.set(0, -0.075, 0)
    slab.receiveShadow = true
    this.model.add(slab)

    // floors per room type, world-space UVs so patterns line up across tiles
    const byType = new Map<RoomType, THREE.BufferGeometry[]>()
    for (const r of rooms) {
      for (const q of r.rects) {
        const g = box(q.w * s, 0.03, q.h * s, X(q.x + q.w / 2), 0.015, Z(q.y + q.h / 2), 0)
        worldUV(g, floorTile(r.type))
        if (!byType.has(r.type)) byType.set(r.type, [])
        byType.get(r.type)!.push(g)
      }
    }
    for (const [type, gs] of byType) add(gs, this.mats.floor(type), false)

    // plan underlay on the slab, so the drawing and the model can be compared
    if (o.underlay && p.image) {
      if (this.underlaySrc !== p.image) {
        this.underlayTex?.dispose()
        this.underlayTex = new THREE.TextureLoader().load(p.image)
        this.underlayTex.colorSpace = THREE.SRGBColorSpace
        this.underlayTex.anisotropy = 8
        this.underlaySrc = p.image
      }
      const um = new THREE.MeshBasicMaterial({ map: this.underlayTex, transparent: true, opacity: 0.55, depthWrite: false })
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(p.imgW * s, p.imgH * s), um)
      plane.rotation.x = -Math.PI / 2
      plane.position.set(X(p.imgW / 2), 0.004, Z(p.imgH / 2))
      plane.renderOrder = -1
      this.model.add(plane)
    }

    if (o.roof) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(sizeX + 0.5, 0.2, sizeZ + 0.5), this.mats.roof)
      roof.position.set(0, H + 0.1, 0)
      roof.castShadow = roof.receiveShadow = true
      this.model.add(roof)
    }

    if (o.furniture) for (const r of rooms) furnish(this.model, r, X, Z, s, this.mats)

    for (const r of rooms) {
      const d = document.createElement('div')
      d.className = 'v-label'
      const b = document.createElement('b')
      b.textContent = r.name
      const sm = document.createElement('small')
      sm.textContent = `${r.area.toFixed(1)} m²`
      d.append(b, sm)
      this.labelsEl.appendChild(d)
      this.labelData.push({ el: d, p: new THREE.Vector3(X(r.centroid.x), 1.4, Z(r.centroid.y)) })
    }
    if (entranceLabel) {
      const d = document.createElement('div')
      d.className = 'v-label entrance'
      d.textContent = 'Main entrance'
      this.labelsEl.appendChild(d)
      this.labelData.push({ el: d, p: entranceLabel })
    }
    this.labelsEl.hidden = !o.labels

    // sun + shadow box sized to the model
    const R2 = this.span * 0.9 + 4
    this.sun.position.set(-R2 * 0.7, R2 * 1.2, R2 * 0.55)
    const sc = this.sun.shadow.camera
    sc.left = sc.bottom = -R2
    sc.right = sc.top = R2
    sc.near = 0.5
    sc.far = R2 * 4
    sc.updateProjectionMatrix()

    // walk spawn: middle of the biggest room
    const big = rooms[0]
    if (this.spawnYaw === null) this.spawn.set(big ? X(big.centroid.x) : 0, EYE, big ? Z(big.centroid.y) : sizeZ / 2 + 2)
    if (frame) this.frame()
  }

  /** Bird's-eye three-quarter view of the whole model. */
  frame() {
    this.setMode('orbit')
    this.placeOrbit()
  }

  private placeOrbit() {
    const aspect = this.camera.aspect || 1.6
    const d = (this.span * 0.95 + 2.5) * (aspect < 1.25 ? Math.min(2.4, (1.25 / aspect) ** 0.9) : 1)
    const f = this.front, side = new THREE.Vector3(-f.z, 0, f.x)
    this.camera.position.set(f.x * d * 0.95 + side.x * d * 0.45, d * 0.75, f.z * d * 0.95 + side.z * d * 0.45)
    this.controls.target.copy(this.center)
    this.controls.update()
    this.lastTouch = performance.now()
  }

  setMode(m: 'orbit' | 'walk') {
    if (m === this.mode) return
    this.mode = m
    this.controls.enabled = m === 'orbit'
    if (m === 'walk') {
      this.camera.position.copy(this.spawn)
      this.yaw = this.spawnYaw ?? this.openestYaw(this.spawn.x, this.spawn.z)
      this.pitch = -0.05
      this.camera.fov = 70
      this.labelsEl.style.visibility = 'hidden'
    } else {
      this.labelsEl.style.visibility = ''
      this.camera.fov = 50
      this.placeOrbit()
    }
    this.camera.updateProjectionMatrix()
    this.onModeChange?.(m)
  }

  private bindWalk() {
    const el = this.renderer.domElement
    let drag: { x: number; y: number } | null = null
    el.addEventListener('pointerdown', (e) => { if (this.mode === 'walk') { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture?.(e.pointerId) } })
    el.addEventListener('pointermove', (e) => {
      if (!drag || this.mode !== 'walk') return
      this.yaw -= (e.clientX - drag.x) * 0.0045
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - (e.clientY - drag.y) * 0.004))
      drag = { x: e.clientX, y: e.clientY }
    })
    el.addEventListener('pointerup', () => (drag = null))
    el.addEventListener('pointercancel', () => (drag = null))
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'walk') return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.code === 'Escape') return this.setMode('orbit')
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault()
      this.keys.add(e.code)
    })
    window.addEventListener('keyup', (e) => this.keys.delete(e.code))
    window.addEventListener('blur', () => this.keys.clear())
  }

  private tick() {
    const now = performance.now()
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    if (this.mode === 'orbit') {
      this.controls.autoRotate = this.turntable && now - this.lastTouch > 5000
      this.controls.update()
    }
    else {
      const k = this.keys, wi = this.walkInput
      const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + wi.f - wi.b
      const st = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + wi.r - wi.l
      const turn = (k.has('ArrowLeft') || k.has('KeyQ') ? 1 : 0) - (k.has('ArrowRight') || k.has('KeyE') ? 1 : 0) + wi.tl - wi.tr
      const run = k.has('ShiftLeft') || k.has('ShiftRight')
      this.yaw += turn * 1.7 * dt
      const sp = (run ? 3.2 : 1.5) * dt
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw)
      const dx = (-sy * f + cy * st) * sp, dz = (-cy * f - sy * st) * sp
      const pos = this.camera.position
      // slide along walls: try both axes, then each alone
      if (!this.hits(pos.x + dx, pos.z + dz)) { pos.x += dx; pos.z += dz }
      else if (!this.hits(pos.x + dx, pos.z)) pos.x += dx
      else if (!this.hits(pos.x, pos.z + dz)) pos.z += dz
      pos.y = EYE
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    }
    this.renderer.render(this.scene, this.camera)
    this.placeLabels()
  }

  /** face the direction with the longest clear view from (x, z) */
  private openestYaw(x: number, z: number) {
    let best = Math.PI, bestD = -1
    for (let k = 0; k < 16; k++) {
      const yaw = (k / 16) * Math.PI * 2
      const dx = -Math.sin(yaw), dz = -Math.cos(yaw)
      let d = 0
      while (d < 25 && !this.hits(x + dx * d, z + dz * d)) d += 0.1
      if (d > bestD) { bestD = d; best = yaw }
    }
    return best
  }

  private hits(x: number, z: number) {
    for (const q of this.solids) {
      const dx = x - q.cx, dz = z - q.cz
      const u = dx * q.c + dz * q.s, v = -dx * q.s + dz * q.c
      if (Math.abs(u) < q.hl + R && Math.abs(v) < q.ht + R) {
        // rounded corners: allow brushing past ends
        const ou = Math.max(0, Math.abs(u) - q.hl), ov = Math.max(0, Math.abs(v) - q.ht)
        if (ou * ou + ov * ov < R * R) return true
      }
    }
    return false
  }

  private v = new THREE.Vector3()
  private placeLabels() {
    if (this.labelsEl.hidden || !this.labelData.length) return
    const w = this.el.clientWidth, h = this.el.clientHeight
    for (const l of this.labelData) {
      this.v.copy(l.p).project(this.camera)
      const vis = this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1
      l.el.style.display = vis ? '' : 'none'
      if (vis) l.el.style.transform = `translate(${((this.v.x + 1) / 2) * w}px, ${((1 - this.v.y) / 2) * h}px) translate(-50%, -50%)`
    }
  }

  snapshot(): Promise<Blob | null> {
    this.renderer.render(this.scene, this.camera)
    return new Promise((res) => this.renderer.domElement.toBlob((b) => res(b), 'image/png'))
  }

  /** Binary glTF of the model (no underlay). */
  exportGLB(): Promise<ArrayBuffer> {
    const copy = this.model.clone(true)
    copy.children = copy.children.filter((c) => !((c as THREE.Mesh).material instanceof THREE.MeshBasicMaterial))
    return new Promise((res, rej) => new GLTFExporter().parse(copy, (r) => res(r as ArrayBuffer), (e) => rej(e), { binary: true }))
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.renderer.dispose()
  }
}

// ---------------------------------------------------------------------------

function box(sx: number, sy: number, sz: number, x: number, y: number, z: number, ry: number) {
  const g = new THREE.BoxGeometry(sx, sy, sz)
  if (ry) g.rotateY(ry)
  g.translate(x, y, z)
  return g
}

function worldUV(g: THREE.BufferGeometry, tile: number) {
  const pos = g.attributes.position as THREE.BufferAttribute
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile)
  uv.needsUpdate = true
}

const floorTile = (t: RoomType) => (t === 'bath' || t === 'kitchen' ? 1.2 : t === 'garage' || t === 'store' ? 3 : 2.4)

function canvasTex(draw: (g: CanvasRenderingContext2D, n: number) => void, n = 256) {
  const c = document.createElement('canvas')
  c.width = c.height = n
  draw(c.getContext('2d')!, n)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function makeMaterials() {
  const wood = canvasTex((g, n) => {
    const cols = ['#b98a5e', '#c49668', '#ad7f55', '#bf9063', '#b58658', '#c79b6c']
    const rows = 6
    for (let r = 0; r < rows; r++) {
      const off = (r * 0.37 * n) % n
      for (let k = -1; k < 3; k++) {
        g.fillStyle = cols[(r * 3 + k + 6) % cols.length]
        g.fillRect(off + k * n * 0.5, (r * n) / rows, n * 0.5, n / rows)
        g.fillStyle = 'rgba(60,35,15,0.35)'
        g.fillRect(off + k * n * 0.5, (r * n) / rows, 1.5, n / rows)
      }
      g.fillStyle = 'rgba(60,35,15,0.3)'
      g.fillRect(0, (r * n) / rows, n, 1.5)
    }
  })
  const tile = (base: string, line: string) =>
    canvasTex((g, n) => {
      g.fillStyle = base
      g.fillRect(0, 0, n, n)
      g.fillStyle = line
      for (let i = 0; i < 4; i++) { g.fillRect((i * n) / 4, 0, 2, n); g.fillRect(0, (i * n) / 4, n, 2) }
    })
  const conc = canvasTex((g, n) => {
    g.fillStyle = '#a9aca8'
    g.fillRect(0, 0, n, n)
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`; g.fillRect(Math.random() * n, Math.random() * n, 3, 3) }
  })
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o })
  const floors: Partial<Record<RoomType, THREE.Material>> = {}
  const floorFor = (t: RoomType) => {
    if (floors[t]) return floors[t]!
    let m: THREE.Material
    if (t === 'bath') m = std({ map: tile('#dfe7ea', '#b9c6cb'), roughness: 0.35 })
    else if (t === 'kitchen') m = std({ map: tile('#ece7de', '#c9c0b0'), roughness: 0.45 })
    else if (t === 'garage' || t === 'store') m = std({ map: conc, roughness: 0.9 })
    else if (t === 'corridor') m = std({ map: tile('#e6e1d7', '#cfc8ba'), roughness: 0.5 })
    else if (t === 'other') m = std({ color: 0xe3e0d8, roughness: 0.7 })
    else m = std({ map: wood, roughness: 0.55 })
    return (floors[t] = m)
  }
  return {
    wall: std({ color: 0xf4f2ec, roughness: 0.92 }),
    cap: std({ color: 0xd40000, roughness: 0.45 }),
    mainDoor: std({ color: 0x1c1d20, roughness: 0.35, metalness: 0.3 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    frame: std({ color: 0x3a3d42, roughness: 0.5, metalness: 0.2 }),
    door: std({ color: 0x8a5a36, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa8cde6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }),
    slab: std({ color: 0xbfc2bd, roughness: 0.95 }),
    roof: std({ color: 0x55595f, roughness: 0.85 }),
    floor: floorFor,
    fabric: std({ color: 0x5d6b7a, roughness: 0.95 }),
    fabricWarm: std({ color: 0xc9b79c, roughness: 0.95 }),
    linen: std({ color: 0xf3f1ea, roughness: 0.9 }),
    timber: std({ color: 0x8b6a4c, roughness: 0.6 }),
    white: std({ color: 0xf7f7f5, roughness: 0.3 }),
    dark: std({ color: 0x2c2f34, roughness: 0.5 }),
    steel: std({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.6 }),
    rug: std({ color: 0xb4532a, roughness: 1 }),
    car: std({ color: 0x2f5e9e, roughness: 0.35, metalness: 0.4 }),
  }
}
type Mats = ReturnType<typeof makeMaterials>

/** Simple furniture by room type, laid out in the room's largest rectangle along its long side. */
function furnish(group: THREE.Group, r: Room, X: (v: number) => number, Z: (v: number) => number, s: number, m: Mats) {
  const big = r.rects.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), r.rects[0])
  if (!big) return
  const W = big.w * s, D = big.h * s
  const cx = X(big.x + big.w / 2), cz = Z(big.y + big.h / 2)
  const alongX = W >= D
  const LU = alongX ? W : D, LV = alongX ? D : W
  // place a box at (u, v) in room-local coords (u along the long side, from the centre)
  const put = (u: number, v: number, su: number, sv: number, h: number, mat: THREE.Material, y0 = 0) => {
    const g = alongX ? box(su, h, sv, cx + u, y0 + h / 2 + 0.03, cz + v, 0) : box(sv, h, su, cx + v, y0 + h / 2 + 0.03, cz + u, 0)
    const mesh = new THREE.Mesh(g, mat)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  const e = 0.12 // clearance from walls
  switch (r.type) {
    case 'bedroom': {
      if (LU < 2.6 || LV < 2.2) return
      const bu = -LU / 2 + e + 1.05
      put(bu, 0, 2.05, 1.6, 0.32, m.timber)
      put(bu + 0.05, 0, 1.9, 1.5, 0.18, m.linen, 0.32)
      put(-LU / 2 + e + 0.05, 0, 0.08, 1.7, 1.0, m.timber)
      put(bu + 0.55, 0, 0.9, 1.52, 0.06, m.fabric, 0.5)
      for (const sv of [-1, 1]) put(-LU / 2 + e + 0.4, sv * 1.15, 0.45, 0.45, 0.5, m.timber)
      if (LV > 2.8) put(LU / 2 - e - 1.0, LV / 2 - e - 0.3, 1.8, 0.58, 2.1, m.white)
      break
    }
    case 'living': {
      if (LU < 3 || LV < 2.6) return
      put(0, LV / 2 - e - 0.45, 2.3, 0.9, 0.42, m.fabric)
      put(0, LV / 2 - e - 0.1, 2.3, 0.2, 0.82, m.fabric)
      put(0, 0.25, 2.6, 1.8, 0.01, m.rug)
      put(0, 0.1, 1.1, 0.6, 0.4, m.timber)
      put(0, -LV / 2 + e + 0.22, 1.9, 0.42, 0.5, m.dark)
      put(0, -LV / 2 + e + 0.06, 1.4, 0.06, 0.8, m.dark, 0.75)
      if (LU > 4.2) put(LU / 2 - e - 0.45, 0.4, 0.85, 0.85, 0.42, m.fabricWarm)
      break
    }
    case 'dining': {
      if (LU < 2.4 || LV < 2.2) return
      put(0, 0, 1.8, 0.95, 0.06, m.timber, 0.7)
      for (const su of [-0.8, 0.8]) for (const sv of [-0.38, 0.38]) put(su, sv, 0.06, 0.06, 0.7, m.dark)
      for (const su of [-0.55, 0, 0.55]) for (const sv of [-1, 1]) {
        put(su, sv * 0.72, 0.44, 0.42, 0.45, m.fabricWarm)
        put(su, sv * 0.93, 0.44, 0.05, 0.9, m.fabricWarm)
      }
      break
    }
    case 'kitchen': {
      if (LU < 2 || LV < 1.6) return
      const run = Math.min(LU - 2 * e, 3.6)
      put(0, LV / 2 - e - 0.3, run, 0.6, 0.88, m.white)
      put(0, LV / 2 - e - 0.3, run, 0.62, 0.04, m.dark, 0.88)
      put(0, LV / 2 - e - 0.17, run, 0.35, 0.7, m.white, 1.5)
      put(-LU / 2 + e + 0.36, -LV / 2 + e + 0.36, 0.7, 0.7, 1.85, m.steel)
      if (LV > 3) put(0.2, -0.2, 1.4, 0.8, 0.9, m.timber)
      break
    }
    case 'bath': {
      if (LU < 1.4 || LV < 1.2) return
      put(-LU / 2 + e + 0.45, -LV / 2 + e + 0.45, 0.9, 0.9, 0.06, m.white)
      put(LU / 2 - e - 0.3, -LV / 2 + e + 0.25, 0.38, 0.5, 0.42, m.white)
      put(LU / 2 - e - 0.3, -LV / 2 + e + 0.08, 0.4, 0.18, 0.8, m.white)
      put(0.1, LV / 2 - e - 0.22, 0.6, 0.45, 0.85, m.white)
      break
    }
    case 'office': {
      if (LU < 2 || LV < 1.8) return
      put(0, -LV / 2 + e + 0.35, 1.4, 0.7, 0.05, m.timber, 0.72)
      for (const su of [-0.65, 0.65]) put(su, -LV / 2 + e + 0.35, 0.05, 0.65, 0.72, m.dark)
      put(0, -LV / 2 + e + 1.0, 0.55, 0.55, 0.48, m.dark)
      put(LU / 2 - e - 0.2, 0.3, 0.35, 1.2, 1.9, m.timber)
      break
    }
    case 'garage': {
      if (LU < 5 || LV < 2.6) return
      put(0, 0, 4.4, 1.8, 0.75, m.car, 0.18)
      put(-0.2, 0, 2.3, 1.62, 0.55, m.car, 0.9)
      put(-0.2, 0, 2.2, 1.64, 0.45, m.glass, 0.95)
      for (const su of [-1.4, 1.4]) for (const sv of [-0.82, 0.82]) put(su, sv, 0.64, 0.24, 0.64, m.dark)
      break
    }
    case 'store': {
      if (LU < 1.2 || LV < 1) return
      put(0, -LV / 2 + e + 0.22, Math.min(LU - 2 * e, 2.4), 0.42, 1.9, m.timber)
      break
    }
  }
}

function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const mat = mesh.material as THREE.Material | undefined
    if (mat && (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) mat.dispose()
  })
}
