import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { Handle } from './env/handles'
import { assetById } from './env/catalog'
import { footprintRings, levelBelow, levelsByHeight, SLAB, stairShape, storeyRise, underlayOf } from './build/levels'
import { findRooms, planOfLevel } from './rooms'
import { EnvScene } from './env/scene'
import { Atmosphere } from './env/atmosphere'
import { neighbourPlace, NEIGHBOUR_SIZE, type Environment, type Rect } from './env/model'
import { disposeAssets } from './env/builders'
import { disposePeople } from './env/people'
import type { Room, RoomType } from './types'
import { type Level, type Project } from './model'
import { DEFAULTS, styleOf } from './types'
import { inRoom, len, wallBounds } from './geometry'
import { buildRoof, footprint, type RoofOpts, type RoofStyle } from './roof'

export interface BuildOptions {
  furniture: boolean
  roof: RoofStyle
  /** roof pitch and overhang */
  roofOpts?: RoofOpts
  underlay: boolean
  labels: boolean
  /** main entrance, with the outward normal in plan pixels */
  entrance?: { wallId: string; openingId: string; out: { x: number; y: number } } | null
  /** show floors up to this level index (and the roof only when it's the top); all when undefined */
  upTo?: number
}

interface Solid { cx: number; cz: number; hl: number; ht: number; c: number; s: number }

const EYE = 1.6
const R = 0.22

/** what the pointer picked in the environment */
export interface EnvPick { kind: 'object' | 'line' | 'zone' | 'neighbour'; id: string }
/** a transform made with the gizmo, in plan terms */
export interface EnvMove { x: number; y: number; lift: number; rot: number; scale: [number, number, number] }
export type GizmoMode = 'translate' | 'rotate' | 'scale'
/** a drag handle on a road, path, wall or planting zone, in plan metres */
export type EnvHandle = Handle
export type HandlePhase = 'down' | 'move' | 'up' | 'double'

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
  private labelData: { el: HTMLDivElement; p: THREE.Vector3; level: number }[] = []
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

  // ---- environment
  readonly env = new EnvScene()
  private atmo = new Atmosphere()
  private hemi!: THREE.HemisphereLight
  /** the environment is showing (sky, terrain…) rather than the studio look */
  envOn = false
  private envData: Environment | null = null
  private envSolids: Solid[] = []
  /** plan → scene: the building's centre sits at the scene origin */
  private origin = new THREE.Vector3()
  private gizmo!: TransformControls
  private selBox = new THREE.Box3Helper(new THREE.Box3(), 0xe10600)
  private selected: EnvPick | null = null
  /** pointer picks environment objects (Environment Studio open) */
  envEdit = false
  /** the next click on the ground places something */
  placing = false
  onEnvPick?: (p: EnvPick | null) => void
  onEnvMove?: (p: EnvPick, m: EnvMove) => void
  onEnvPlace?: (pt: { x: number; y: number }) => void
  /** Studio: furniture goes on the floor at this height (m), or on the ground (null) */
  placeHeight: number | null = null
  /** pointer over the ground while a brush is active (to draw the brush ring) */
  onHover?: (pt: { x: number; y: number }) => void
  /** drag handles of the selected line or zone */
  onHandle?: (h: EnvHandle, pt: { x: number; y: number }, phase: HandlePhase) => void
  private handles: THREE.Group | null = null
  private handleDrag: EnvHandle | null = null
  private lastHandleUp = { t: 0, key: '' }
  /** snap moves to 10 cm, turns to 15° and sizes to 5 % */
  snap = true
  /** terrain brushes: down / move / up with plan points */
  brush: ((pt: { x: number; y: number }, phase: 'down' | 'move' | 'up') => void) | null = null
  private ray = new THREE.Raycaster()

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

    this.makeEnvironment()
    this.scene.environmentIntensity = 0.55
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x2a2a2a, 0.85)
    this.scene.add(this.hemi)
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
    this.scene.add(this.ground, this.model, this.env.root)
    this.selBox.visible = false
    this.scene.add(this.selBox)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.screenSpacePanning = true
    this.controls.autoRotateSpeed = 0.55
    this.controls.addEventListener('start', () => { this.lastTouch = performance.now(); this.controls.autoRotate = false })
    this.controls.addEventListener('end', () => { this.lastTouch = performance.now() })

    this.bindWalk()
    this.bindEnv()
    // The browser can drop the GPU context (driver reset, too many tabs, sleep).
    // three.js re-uploads meshes and textures on restore; the environment map
    // lives only on the GPU, so it is made again.
    const canvas = this.renderer.domElement
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.lost = true
      this.onContextLost?.()
    })
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false
      this.makeEnvironment()
      this.onContextRestored?.()
    })
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(el)
    this.resize()
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      if (document.hidden || this.lost) return
      this.tick()
    }
    loop()
  }

  /** true while the GPU context is gone */
  lost = false
  onContextLost?: () => void
  onContextRestored?: () => void
  private envMap: THREE.Texture | null = null
  private abort = new AbortController()
  private ro!: ResizeObserver

  private makeEnvironment() {
    this.envMap?.dispose()
    const pm = new THREE.PMREMGenerator(this.renderer)
    this.envMap = pm.fromScene(new RoomEnvironment(), 0.04).texture
    pm.dispose()
    this.scene.environment = this.envMap
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** Rebuild the model: every floor at its level. Keeps the camera unless `frame` is set. */
  build(p: Project, rooms: Room[], o: BuildOptions, frame = false) {
    disposeGroup(this.model)
    this.model.clear()
    this.labelsEl.textContent = ''
    this.labelData = []
    this.solids = []
    this.levelSolids = new Map()
    this.stepsWorld = []
    this.levelY = new Map()
    const order = levelsByHeight(p).filter((i) => p.levels[i].walls.length)
    if (!order.length) return
    const ground = order[0], top = order[order.length - 1]
    // the plan is in metres: s converts plan units to scene metres
    const s = 1
    const { x0, y0, x1, y1 } = wallBounds(order.flatMap((i) => p.levels[i].walls)) ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
    this.origin.set(-cx, 0, -cy)
    this.env.root.position.copy(this.origin)
    // the ground floor's box keeps the garden level with it (the Environment Studio)
    this.buildingRect = wallBounds(p.levels[ground].walls) ?? { x0, y0, x1, y1 }
    const X = (px: number) => (px - cx) * s
    const Z = (py: number) => (py - cy) * s
    const sizeX = (x1 - x0) * s, sizeZ = (y1 - y0) * s
    this.span = Math.max(sizeX, sizeZ, 4)
    let entranceLabel: THREE.Vector3 | null = null
    this.spawnYaw = null
    this.front.set(0.45, 0, 1).normalize()
    const show = (li: number) => o.upTo === undefined || p.levels[li].elevation <= p.levels[o.upTo].elevation + 0.01

    const buildLevel = (li: number, lvRooms: Room[], target: THREE.Group) => {
    const lv = p.levels[li]
    const H = lv.wallHeight
    const solids: Solid[] = []
    this.levelSolids.set(li, solids)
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
      for (const w of lv.walls) {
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
          if (block) solids.push({ cx: m.x, cz: m.z, hl: (u1 - u0) / 2, ht: t / 2, c, s: sn })
        }
        const ops = [...w.openings].map((op) => ({ ...op, u0: Math.max(0, op.at * s - (op.w * s) / 2), u1: Math.min(L, op.at * s + (op.w * s) / 2) })).sort((a, b) => a.u0 - b.u0)
        let u = 0
        // a leaf hinged at `hu` (wall-local), `wL` wide, opening toward `dir` (+1/-1 along the wall) and swung to `side`
        const leaf = (hu: number, wL: number, dir: 1 | -1, side: 1 | -1, deg: number, head: number, out: THREE.BufferGeometry[], thick = 0.04) => {
          const hinge = at(hu, side * (t / 2 - 0.02))
          const g = new THREE.BoxGeometry(wL, head - 0.02, thick)
          g.translate((dir * wL) / 2, (head - 0.02) / 2, 0)
          g.applyMatrix4(new THREE.Matrix4().makeRotationY(-(th + dir * side * (deg * Math.PI) / 180)))
          g.translate(hinge.x, 0.01, hinge.z)
          out.push(g)
        }
        for (const op of ops) {
          piece(u, op.u0, 0, H, true)
          const style = styleOf(op, s)
          const head = Math.min(H - 0.05, op.head ?? DEFAULTS.head)
          piece(op.u0, op.u1, head, H, false)
          const wdt = op.u1 - op.u0
          const m = at((op.u0 + op.u1) / 2)
          if (op.kind === 'window') {
            const sill = Math.max(0, Math.min(head - 0.3, op.sill ?? DEFAULTS.sill))
            piece(op.u0, op.u1, 0, sill, true)
            const hh = head - sill
            // frame: sill board, head, jambs
            frameG.push(box(wdt, 0.05, t + 0.04, m.x, sill + 0.025, m.z, -th))
            frameG.push(box(wdt, 0.04, t * 0.6, m.x, head - 0.02, m.z, -th))
            for (const e of [op.u0 + 0.02, op.u1 - 0.02]) { const q = at(e); frameG.push(box(0.04, hh, t * 0.6, q.x, (sill + head) / 2, q.z, -th)) }
            if (style === 'louvre') {
              // glass blades, tilted open, every 10 cm
              const n = Math.max(3, Math.floor((hh - 0.08) / 0.1))
              for (let i = 0; i < n; i++) {
                const y = sill + 0.06 + (i + 0.5) * ((hh - 0.12) / n)
                const g = new THREE.BoxGeometry(wdt - 0.1, 0.095, 0.006)
                g.applyMatrix4(new THREE.Matrix4().makeRotationX(0.5))
                g.applyMatrix4(new THREE.Matrix4().makeRotationY(-th))
                g.translate(m.x, y, m.z)
                glassG.push(g)
              }
              for (const e of [op.u0 + 0.06, op.u1 - 0.06]) { const q = at(e); frameG.push(box(0.025, hh - 0.08, 0.06, q.x, (sill + head) / 2, q.z, -th)) }
            } else if (style === 'sliding') {
              // two panes on separate tracks, one slid partly open
              const pw = wdt / 2 + 0.03
              for (const [k, dv, du] of [[0, -0.025, -wdt / 4], [1, 0.025, wdt / 4 - wdt * 0.18]] as const) {
                const q = at((op.u0 + op.u1) / 2 + du, dv)
                glassG.push(box(pw - 0.06, hh - 0.08, 0.015, q.x, (sill + head) / 2, q.z, -th))
                for (const e of [-pw / 2, pw / 2]) { const r = at((op.u0 + op.u1) / 2 + du + e, dv); frameG.push(box(0.035, hh - 0.06, 0.03, r.x, (sill + head) / 2, r.z, -th)) }
                void k
              }
            } else {
              glassG.push(box(wdt - 0.06, hh - 0.06, 0.02, m.x, (sill + head) / 2, m.z, -th))
              if (style === 'casement') {
                const panes = Math.max(1, Math.round(wdt / 0.6))
                for (let i = 1; i < panes; i++) { const q = at(op.u0 + (wdt * i) / panes); frameG.push(box(0.035, hh, 0.05, q.x, (sill + head) / 2, q.z, -th)) }
                if (hh > 1.1) frameG.push(box(wdt, 0.035, 0.05, m.x, head - 0.35, m.z, -th))
              }
            }
          } else if (o.entrance?.openingId === op.id) {
            // main entrance: dark leaf (or leaves), landing, canopy with a red light line
            const outSign = o.entrance.out.x * -sn + o.entrance.out.y * c >= 0 ? 1 : -1
            const inSide = (-outSign) as 1 | -1
            if (style === 'double') { leaf(op.u0 + 0.025, wdt / 2 - 0.03, 1, inSide, 70, head, mainDoorG, 0.05); leaf(op.u1 - 0.025, wdt / 2 - 0.03, -1, inSide, 70, head, mainDoorG, 0.05) }
            else if (style === 'sliding') { const q = at((op.u0 + op.u1) / 2 + wdt * 0.45, inSide * (t / 2 + 0.03)); mainDoorG.push(box(wdt, head - 0.02, 0.04, q.x, head / 2, q.z, -th)) }
            else if (style !== 'opening') { const hu = op.hinge === 'b' ? op.u1 - 0.025 : op.u0 + 0.025; leaf(hu, wdt - 0.05, op.hinge === 'b' ? -1 : 1, inSide, 70, head, mainDoorG, 0.05) }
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
            this.entranceLabelAt = new THREE.Vector3(lab.x, 0.9, lab.z)
          } else {
            const side = (op.side ?? 1) as 1 | -1
            if (style === 'single') {
              const hu = op.hinge === 'b' ? op.u1 - 0.025 : op.u0 + 0.025
              leaf(hu, wdt - 0.05, op.hinge === 'b' ? -1 : 1, side, 75, head, doorG)
            } else if (style === 'double') {
              leaf(op.u0 + 0.025, wdt / 2 - 0.03, 1, side, 75, head, doorG)
              leaf(op.u1 - 0.025, wdt / 2 - 0.03, -1, side, 75, head, doorG)
            } else if (style === 'sliding') {
              // leaf on the wall face, slid most of the way open
              const q = at((op.u0 + op.u1) / 2 + (op.hinge === 'b' ? -1 : 1) * wdt * 0.6, side * (t / 2 + 0.03))
              doorG.push(box(wdt, head - 0.02, 0.035, q.x, head / 2, q.z, -th))
              const r = at((op.u0 + op.u1) / 2 + (op.hinge === 'b' ? -1 : 1) * wdt * 0.3, side * (t / 2 + 0.03))
              frameG.push(box(wdt * 2, 0.04, 0.05, r.x, head + 0.02, r.z, -th))
            }
            if (style !== 'opening') for (const e of [op.u0 + 0.02, op.u1 - 0.02]) { const q = at(e); frameG.push(box(0.04, head, t + 0.02, q.x, head / 2, q.z, -th)) }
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
      target.add(mesh)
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

    // floors per room type, world-space UVs so patterns line up across tiles
    const byType = new Map<RoomType, THREE.BufferGeometry[]>()
    for (const r of lvRooms) {
      for (const q of r.rects) {
        const g = box(q.w * s, 0.03, q.h * s, X(q.x + q.w / 2), 0.015, Z(q.y + q.h / 2), 0)
        worldUV(g, floorTile(r.type))
        if (!byType.has(r.type)) byType.set(r.type, [])
        byType.get(r.type)!.push(g)
      }
    }
    for (const [type, gs] of byType) add(gs, this.mats.floor(type), false)

    // stairs up from this floor: solid concrete steps, and walkable
    const rise = storeyRise(p, li)
    const stepG: THREE.BufferGeometry[] = []
    for (const st of lv.stairs ?? []) {
      const sh = stairShape(st, rise)
      for (const q of sh.steps) {
        const pts = q.corners.map((c) => new THREE.Vector2(X(c.x), -Z(c.y)))
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: q.top, bevelEnabled: false })
        g.rotateX(-Math.PI / 2)
        stepG.push(g)
        this.stepsWorld.push({ level: li, poly: q.corners.map((c) => ({ x: X(c.x), z: Z(c.y) })), y: lv.elevation + q.top })
      }
    }
    add(stepG, this.mats.slab)

    if (o.furniture) {
      const blockers = blockersOf(lv, X, Z, s)
      // keep furniture off the stairs going up, and out of the hole of a stair coming up
      const bi = levelBelow(p, li)
      const stairs = [...(lv.stairs ?? []).map((st) => stairShape(st, rise)), ...(bi === undefined ? [] : (p.levels[bi].stairs ?? []).map((st) => stairShape(st, storeyRise(p, bi))))]
      for (const sh of stairs) for (const q of sh.steps) {
        const c = q.corners.reduce((a, b) => ({ x: a.x + b.x / 4, y: a.y + b.y / 4 }), { x: 0, y: 0 })
        const r = Math.max(...q.corners.map((k) => Math.hypot(k.x - c.x, k.y - c.y))) * s
        blockers.push({ x: X(c.x), z: Z(c.y), r: r + 0.15, tallOnly: false })
      }
      for (const z of furnitureZones(lv, lvRooms)) furnish(target, z, X, Z, s, this.mats, blockers, lv.elevation)
    }

    // with a roof on, room names would float over it
    for (const r of o.roof === 'none' || li !== top ? lvRooms : []) {
      const d = document.createElement('div')
      d.className = 'v-label'
      const b = document.createElement('b')
      b.textContent = r.name
      const sm = document.createElement('small')
      sm.textContent = `${r.area.toFixed(1)} m²`
      d.append(b, sm)
      this.labelsEl.appendChild(d)
      this.labelData.push({ el: d, p: new THREE.Vector3(X(r.centroid.x), lv.elevation + 1.4, Z(r.centroid.y)), level: li })
    }
    return H
    }

    for (const li of order) {
      const lv = p.levels[li]
      const g = new THREE.Group()
      g.name = lv.name || `Level ${li + 1}`
      g.position.y = lv.elevation
      g.userData.level = li
      g.visible = show(li)
      this.model.add(g)
      this.levelY.set(li, lv.elevation)
      const lvRooms = li === p.active ? rooms : findRooms(planOfLevel(lv, underlayOf(p, lv)))
      const H = buildLevel(li, lvRooms, g)
      if (li === ground) {
        // the ground slab under everything
        const slab = new THREE.Mesh(new THREE.BoxGeometry(sizeX + 1.6, 0.15, sizeZ + 1.6), this.mats.slab)
        slab.position.set(0, -0.075, 0)
        slab.receiveShadow = true
        g.add(slab)
        // plan underlay on the slab, so the drawing and the model can be compared
        const ul = p.underlay
        if (o.underlay && ul.image) {
          if (this.underlaySrc !== ul.image) {
            this.underlayTex?.dispose()
            this.underlayTex = new THREE.TextureLoader().load(ul.image)
            this.underlayTex.colorSpace = THREE.SRGBColorSpace
            this.underlayTex.anisotropy = 8
            this.underlaySrc = ul.image
          }
          const um = new THREE.MeshBasicMaterial({ map: this.underlayTex, transparent: true, opacity: 0.55, depthWrite: false })
          const uw = ul.w * ul.mPerPx, uh = ul.h * ul.mPerPx
          const plane = new THREE.Mesh(new THREE.PlaneGeometry(uw, uh), um)
          plane.rotation.x = -Math.PI / 2
          plane.position.set(X(uw / 2 + (ul.ox ?? 0)), 0.004, Z(uh / 2 + (ul.oy ?? 0)))
          plane.renderOrder = -1
          g.add(plane)
        }
      } else {
        // the floor slab of an upper level, under its own outline, with holes over the stairs that come up to it
        const t = lv.slab ?? SLAB
        const below = levelBelow(p, li)
        const holes = below === undefined ? [] : (p.levels[below].stairs ?? []).map((st) => stairShape(st, storeyRise(p, below)).outline)
        for (const ring of footprintRings(lv.walls)) {
          const shape = new THREE.Shape(ring.map((q) => new THREE.Vector2(X(q.x), -Z(q.y))))
          for (const h of holes) shape.holes.push(new THREE.Path(h.map((q) => new THREE.Vector2(X(q.x), -Z(q.y)))))
          const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false })
          geo.rotateX(-Math.PI / 2)
          geo.translate(0, -t, 0)
          const m = new THREE.Mesh(geo, this.mats.slab)
          m.castShadow = m.receiveShadow = true
          g.add(m)
        }
      }
      if (li === top && o.roof !== 'none') {
        const rects = footprint(lv, lvRooms, X, Z)
        const roof = buildRoof(rects, o.roof, H, { roof: this.mats.roof, wall: this.mats.gable, fascia: this.mats.wall }, o.roofOpts)
        roof.visible = o.upTo === undefined || o.upTo === top
        g.add(roof)
      }
      if (li === ground) entranceLabel = this.entranceLabelAt ?? entranceLabel
    }
    this.solids = this.levelSolids.get(ground) ?? []
    this.walkLevel = ground
    if (o.furniture) this.syncAutoFurniture()

    if (entranceLabel) {
      const d = document.createElement('div')
      d.className = 'v-label entrance'
      d.textContent = 'Main entrance'
      this.labelsEl.appendChild(d)
      this.labelData.push({ el: d, p: entranceLabel, level: ground })
    }
    // room names of the top floor shown only: those below are hidden by its floor
    const shown = order.filter((li) => show(li))
    const topShown = shown[shown.length - 1]
    const keep = (l: { el: HTMLDivElement; level: number }) => l.el.classList.contains('entrance') || l.level === topShown
    for (const l of this.labelData) if (!keep(l)) l.el.remove()
    this.labelData = this.labelData.filter(keep)
    this.labelsEl.hidden = !o.labels

    if (this.envData && this.envOn) this.applyEnv()
    else this.studioLight()

    // walk spawn: middle of the biggest room on the ground floor
    const gRooms = ground === p.active ? rooms : findRooms(planOfLevel(p.levels[ground], underlayOf(p, p.levels[ground])))
    const big = gRooms[0]
    if (this.spawnYaw === null) this.spawn.set(big ? X(big.centroid.x) : 0, EYE, big ? Z(big.centroid.y) : sizeZ / 2 + 2)
    if (frame) this.frame()
  }

  /** collision walls per level, the steps of every stair (world x/z, top y), each level's floor height */
  private levelSolids = new Map<number, Solid[]>()
  private stepsWorld: { level: number; poly: { x: number; z: number }[]; y: number }[] = []
  private levelY = new Map<number, number>()
  /** the level the walker is on */
  private walkLevel = 0
  private entranceLabelAt: THREE.Vector3 | null = null

  private buildingRect: Rect | null = null

  /** the plain showroom look: dark ground, studio sun sized to the model */
  private studioLight() {
    const R2 = this.span * 0.9 + 4
    this.sun.color.set(0xfff3e2)
    this.sun.intensity = 2.2
    this.sun.position.set(-R2 * 0.7, R2 * 1.2, R2 * 0.55)
    this.sun.target.position.set(0, 0, 0)
    if (this.sun.shadow.mapSize.x !== 2048) { this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget }
    const sc = this.sun.shadow.camera
    sc.left = sc.bottom = -R2
    sc.right = sc.top = R2
    sc.near = 0.5
    sc.far = R2 * 4
    sc.updateProjectionMatrix()
    this.hemi.color.set(0xffffff)
    this.hemi.groundColor.set(0x2a2a2a)
    this.hemi.intensity = 0.85
    this.scene.environmentIntensity = 0.55
    this.renderer.toneMappingExposure = 1.05
    this.ground.visible = true
    this.atmo.clear(this.scene)
    this.env.setLampLevel(0)
    this.controls.maxDistance = Infinity
  }

  /**
   * Show (or hide) the surroundings. Hidden — or no environment yet — gives the studio look,
   * so the building can be compared with and without them.
   */
  setEnvironment(e: Environment | undefined) {
    this.envData = e ?? null
    this.envOn = !!e && e.settings.visible
    this.syncAutoFurniture()
    if (!e) { this.env.root.visible = false; this.studioLight(); this.select(null); return }
    this.env.sync(e, this.buildingRect)
    if (this.envOn) this.applyEnv()
    else this.studioLight()
    this.select(this.selected)
  }

  private applyEnv() {
    const e = this.envData!
    this.ground.visible = false
    const lamps = this.atmo.apply({
      scene: this.scene, renderer: this.renderer, sun: this.sun, hemi: this.hemi, time: e.settings.time,
      front: new THREE.Vector3(e.settings.front.x, 0, e.settings.front.y), skyOn: e.settings.sky, span: this.span * 0.9 + 22, quality: e.settings.quality,
    })
    this.env.setLampLevel(lamps)
    this.controls.maxDistance = 260
    this.envSolids = this.solidsOf(e)
  }

  /**
   * The model's automatic furniture (simple shapes per room) steps aside in any room where
   * furniture has been placed from the Studio, so the two never overlap. Hiding the
   * surroundings brings it back.
   */
  private syncAutoFurniture() {
    const e = this.envData
    // furniture stands on the floor whose level its lift is closest to
    const placed = e && e.settings.visible
      ? e.objects.filter((o) => o.visible && o.category === 'furniture').map((o) => ({ x: o.x + this.origin.x, z: o.y + this.origin.z, y: o.lift }))
      : []
    this.model.traverse((g) => {
      const r = g.userData.furnZone as { x0: number; z0: number; x1: number; z1: number; y: number } | undefined
      if (r) g.visible = !placed.some((p) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1 && Math.abs(p.y - r.y) < 1)
    })
  }

  /** walk-mode collision for neighbours, walls, fences, hedges and tree trunks (scene space) */
  private solidsOf(e: Environment): Solid[] {
    const out: Solid[] = []
    const o = this.origin
    const f = e.settings.front
    for (const n of e.neighbours) {
      if (!n.visible) continue
      const p = neighbourPlace(e.settings, n)
      const a = Math.atan2(f.x, f.y) + n.rot
      const sz = NEIGHBOUR_SIZE[n.style] ?? NEIGHBOUR_SIZE.modern
      out.push({ cx: p.centre.x + o.x, cz: p.centre.y + o.z, hl: (sz.w * n.scale) / 2, ht: (sz.d * n.scale) / 2, c: Math.cos(-a), s: Math.sin(-a) })
    }
    for (const l of e.lines) {
      if (!l.visible || (l.kind !== 'wall' && l.kind !== 'fence' && l.kind !== 'hedge')) continue
      for (let i = 0; i < l.points.length - 1; i++) {
        const a = l.points[i], b = l.points[i + 1]
        const L = Math.hypot(b.x - a.x, b.y - a.y), th = Math.atan2(b.y - a.y, b.x - a.x)
        out.push({ cx: (a.x + b.x) / 2 + o.x, cz: (a.y + b.y) / 2 + o.z, hl: L / 2, ht: Math.max(0.05, l.width / 2), c: Math.cos(th), s: Math.sin(th) })
      }
    }
    for (const t of e.objects) {
      if (t.visible && t.category === 'furniture' && !assetById(t.asset)?.walkable) {
        // a rack is a solid box of its footprint
        const d = assetById(t.asset)?.dims ?? [1, 1, 1]
        out.push({ cx: t.x + o.x, cz: t.y + o.z, hl: (d[0] * t.scale[0]) / 2, ht: (d[1] * t.scale[2]) / 2, c: Math.cos(-t.rot), s: Math.sin(-t.rot) })
        continue
      }
      if (t.category === 'furniture') continue
      if (!t.visible || (t.category !== 'tree' && t.asset !== 'outdoor.fountain' && t.asset !== 'outdoor.pergola')) continue
      const r = t.category === 'tree' ? 0.3 : t.asset === 'outdoor.fountain' ? 1.2 : 0.1
      out.push({ cx: t.x + o.x, cz: t.y + o.z, hl: r, ht: r, c: 1, s: 0 })
    }
    return out
  }

  // ------------------------------------------------------------------ environment editing

  private bindEnv() {
    const el = this.renderer.domElement
    this.gizmo = new TransformControls(this.camera, el)
    // bigger handles for fingers
    this.gizmo.setSize(matchMedia('(pointer: coarse)').matches ? 1.3 : 0.85)
    this.scene.add(this.gizmo.getHelper())
    this.gizmo.addEventListener('dragging-changed', (e) => {
      const dragging = (e as unknown as { value: boolean }).value
      this.controls.enabled = !dragging && this.mode === 'orbit'
      if (!dragging) this.emitMove()
    })
    this.gizmo.addEventListener('objectChange', () => {
      // keep objects on the ground while they move
      const obj = this.gizmo.object
      if (obj && this.gizmo.getMode() === 'translate' && this.selected?.kind === 'object') {
        if (this.snap) {
          // 10 cm steps in plan terms (the scene is offset by the origin)
          obj.position.x = Math.round((obj.position.x - this.origin.x) * 10) / 10 + this.origin.x
          obj.position.z = Math.round((obj.position.z - this.origin.z) * 10) / 10 + this.origin.z
        }
        const lift = (obj.userData.lift as number) ?? 0
        obj.position.y = this.env.groundAt(obj.position.x, obj.position.z) + lift
      }
      this.updateSelBox()
    })
    let down: { x: number; y: number; t: number } | null = null
    let brushing = false
    el.addEventListener('pointerdown', (e) => {
      if (!this.envEdit || this.mode !== 'orbit' || e.button !== 0) return
      const h = this.handleAt(e.clientX, e.clientY)
      if (h) {
        const pt = this.planPointAt(e.clientX, e.clientY) ?? { x: h.x, y: h.y }
        this.handleDrag = h
        this.controls.enabled = false
        el.setPointerCapture?.(e.pointerId)
        this.onHandle?.(h, pt, 'down')
        return
      }
      down = { x: e.clientX, y: e.clientY, t: performance.now() }
      if (this.brush && !this.gizmo.dragging) {
        const pt = this.planPointAt(e.clientX, e.clientY)
        if (pt) { brushing = true; this.controls.enabled = false; this.brush(pt, 'down') }
      }
    })
    el.addEventListener('pointermove', (e) => {
      if (this.handleDrag && this.envEdit) {
        const pt = this.planPointAt(e.clientX, e.clientY)
        if (pt) this.onHandle?.(this.handleDrag, pt, 'move')
        return
      }
      if (this.handles && this.envEdit && !e.buttons) el.style.cursor = this.handleAt(e.clientX, e.clientY) ? 'grab' : ''
      if (!this.brush || !this.envEdit) return
      const pt = this.planPointAt(e.clientX, e.clientY)
      if (!pt) return
      this.onHover?.(pt)
      if (brushing) this.brush(pt, 'move')
    })
    el.addEventListener('pointerup', (e) => {
      if (this.handleDrag) {
        const h = this.handleDrag
        this.handleDrag = null
        this.controls.enabled = this.mode === 'orbit'
        const pt = this.planPointAt(e.clientX, e.clientY) ?? { x: h.x, y: h.y }
        this.onHandle?.(h, pt, 'up')
        // a second quick press on the same point handle: double (removes the point)
        const key = `${h.kind}:${h.i}`, now = performance.now()
        if (h.kind === 'point' && this.lastHandleUp.key === key && now - this.lastHandleUp.t < 650) {
          this.lastHandleUp = { t: 0, key: '' }
          this.onHandle?.(h, pt, 'double')
        } else this.lastHandleUp = { t: now, key }
        down = null
        return
      }
      if (brushing) {
        brushing = false
        this.controls.enabled = this.mode === 'orbit'
        const pt = this.planPointAt(e.clientX, e.clientY) ?? { x: 0, y: 0 }
        this.brush?.(pt, 'up')
        down = null
        return
      }
      if (!down || !this.envEdit || this.gizmo.dragging) return
      const click = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500
      down = null
      if (!click) return
      if (this.placing) {
        const pt = this.planPointAt(e.clientX, e.clientY, this.placeHeight)
        if (pt) this.onEnvPlace?.(pt)
        return
      }
      const pick = this.pickAt(e.clientX, e.clientY)
      this.select(pick)
      this.onEnvPick?.(pick)
    })
  }

  private ndc(cx: number, cy: number) {
    const r = this.renderer.domElement.getBoundingClientRect()
    return new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1)
  }

  /** the plan point under the pointer: on the terrain, else on the ground plane */
  /** the plan point under the pointer: on the terrain, or on a floor at `height` (m) */
  planPointAt(cx: number, cy: number, height: number | null = null): { x: number; y: number } | null {
    this.ray.setFromCamera(this.ndc(cx, cy), this.camera)
    if (height !== null) {
      const p = new THREE.Vector3()
      if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), p)) return null
      return { x: p.x - this.origin.x, y: p.z - this.origin.z }
    }
    const terrain = this.env.root.getObjectByName('terrain')
    if (terrain?.visible && this.env.root.visible) {
      const hit = this.ray.intersectObject(terrain, false)[0]
      if (hit) return { x: hit.point.x - this.origin.x, y: hit.point.z - this.origin.z }
    }
    const p = new THREE.Vector3()
    if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null
    return { x: p.x - this.origin.x, y: p.z - this.origin.z }
  }

  private pickAt(cx: number, cy: number): EnvPick | null {
    this.ray.setFromCamera(this.ndc(cx, cy), this.camera)
    const hits = this.ray.intersectObjects(this.env.pickables(), true)
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object
      while (o && !o.userData.env) o = o.parent
      const tag = o?.userData.env as EnvPick | { kind: 'terrain' } | undefined
      if (tag && tag.kind !== 'terrain') return { kind: (tag as EnvPick).kind, id: (tag as EnvPick).id }
    }
    return null
  }

  /** highlight a picked item and attach the gizmo (objects only; locked ones get no gizmo) */
  select(p: EnvPick | null, locked = false) {
    this.selected = p
    const obj = p && this.envOn ? this.env.objectOf(p.kind, p.id) : null
    if (obj && p!.kind === 'object' && !locked && this.envEdit) {
      if (this.gizmo.object !== obj) this.gizmo.attach(obj)
      const o = this.envData?.objects.find((x) => x.id === p!.id)
      obj.userData.lift = o?.lift ?? 0
      obj.userData.person = o?.category === 'person'
      this.gizmo.showY = this.gizmo.getMode() === 'rotate'
      this.gizmo.showX = this.gizmo.showZ = this.gizmo.getMode() !== 'rotate'
      if (this.gizmo.getMode() === 'rotate') this.gizmo.showX = this.gizmo.showZ = false
    } else this.gizmo.detach()
    this.selBox.visible = !!obj
    this.updateSelBox()
  }

  private sketch: THREE.Line | null = null
  /** a preview polyline (line and zone tools), in plan points; null clears it */
  setSketch(pts: { x: number; y: number }[] | null, closed = false) {
    if (this.sketch) { this.env.root.remove(this.sketch); this.sketch.geometry.dispose(); (this.sketch.material as THREE.Material).dispose(); this.sketch = null }
    if (!pts || pts.length < 1) return
    const list = closed && pts.length > 2 ? [...pts, pts[0]] : pts
    const v = list.map((p) => new THREE.Vector3(p.x, this.env.groundAt(p.x, p.y) + 0.12, p.y))
    if (v.length === 1) v.push(v[0].clone().add(new THREE.Vector3(0.01, 0, 0)))
    this.sketch = new THREE.Line(new THREE.BufferGeometry().setFromPoints(v), new THREE.LineBasicMaterial({ color: 0xe10600, depthTest: false, transparent: true }))
    this.sketch.renderOrder = 20
    this.env.root.add(this.sketch)
  }

  /**
   * Drag handles for the selected line or zone: round ones on the points, small
   * ones between points (drag to add a point), a square to move the whole thing,
   * and a diamond to resize a zone. null removes them.
   */
  setHandles(hs: EnvHandle[] | null, active = -1) {
    if (this.handles) {
      this.env.root.remove(this.handles)
      this.handles.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
      this.handles = null
    }
    if (!hs?.length) { this.renderer.domElement.style.cursor = ''; return }
    const g = new THREE.Group()
    g.name = 'handles'
    for (const h of hs) {
      const geo = h.kind === 'point' ? new THREE.SphereGeometry(0.5, 16, 10)
        : h.kind === 'insert' ? new THREE.SphereGeometry(0.32, 12, 8)
        : h.kind === 'move' ? new THREE.BoxGeometry(0.9, 0.9, 0.9)
        : new THREE.OctahedronGeometry(0.6)
      const color = h.kind === 'point' ? (h.i === active ? 0xe10600 : 0xffffff) : h.kind === 'insert' ? 0xffd60a : h.kind === 'move' ? 0xe10600 : 0x3cc8ff
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: h.kind === 'insert' ? 0.8 : 0.95 }))
      m.renderOrder = 30
      m.position.set(h.x, this.env.groundAt(h.x, h.y) + 0.35, h.y)
      m.userData.handle = h
      g.add(m)
    }
    this.handles = g
    this.env.root.add(g)
    this.scaleHandles()
  }

  /** handles stay about the same size on screen */
  private scaleHandles() {
    if (!this.handles) return
    const k = Math.max(0.25, Math.min(3, this.camera.position.distanceTo(this.controls.target) * 0.018))
    for (const m of this.handles.children) m.scale.setScalar(k)
  }

  private handleAt(cx: number, cy: number): EnvHandle | null {
    if (!this.handles) return null
    this.ray.setFromCamera(this.ndc(cx, cy), this.camera)
    const hit = this.ray.intersectObjects(this.handles.children, false)[0]
    return (hit?.object.userData.handle as EnvHandle) ?? null
  }

  /** gizmo snapping (moves snap in 10 cm steps; see the objectChange handler) */
  setSnap(on: boolean) {
    this.snap = on
    this.gizmo.setRotationSnap(on ? Math.PI / 12 : null)
    this.gizmo.setScaleSnap(on ? 0.05 : null)
  }

  /** brush cursor ring on the ground (terrain tools); null hides it */
  private ring: THREE.Mesh | null = null
  setBrushRing(pt: { x: number; y: number } | null, radius = 2) {
    if (!pt) { if (this.ring) this.ring.visible = false; return }
    if (!this.ring) {
      this.ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }))
      this.ring.rotation.x = -Math.PI / 2
      this.ring.renderOrder = 21
      this.env.root.add(this.ring)
    }
    this.ring.visible = true
    this.ring.scale.setScalar(radius)
    this.ring.position.set(pt.x, this.env.groundAt(pt.x, pt.y) + 0.15, pt.y)
  }

  /** the scene stats for the studio's readout */
  envStats() { return { ...this.env.stats(), calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles } }

  setGizmoMode(m: GizmoMode) {
    this.gizmo.setMode(m)
    this.gizmo.setSpace(m === 'translate' ? 'world' : 'local')
    if (this.selected) this.select(this.selected)
  }

  private updateSelBox() {
    if (!this.selBox.visible || !this.selected) return
    const obj = this.env.objectOf(this.selected.kind, this.selected.id)
    if (!obj) { this.selBox.visible = false; return }
    this.selBox.box.setFromObject(obj, true)
    if (this.selBox.box.isEmpty()) this.selBox.box.setFromCenterAndSize(obj.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0.6, 1.8, 0.6))
  }

  private emitMove() {
    const p = this.selected, obj = this.gizmo.object
    if (!p || !obj) return
    const ground = this.env.groundAt(obj.position.x, obj.position.z)
    let sc: [number, number, number] = [obj.scale.x, obj.scale.y, obj.scale.z]
    // people scale evenly and stay human-sized (asset sizes cover children vs adults)
    if (obj.userData.person) { const k = Math.min(1.15, Math.max(0.85, obj.scale.y)); sc = [k, k, k]; obj.scale.setScalar(k) }
    else sc = sc.map((v) => Math.min(6, Math.max(0.2, v))) as [number, number, number]
    this.onEnvMove?.(p, { x: obj.position.x, y: obj.position.z, lift: Math.max(0, obj.position.y - ground), rot: obj.rotation.y, scale: sc })
  }

  /** a higher, wider three-quarter view that takes in the plot and the neighbours */
  frameEnv() {
    this.setMode('orbit')
    const e = this.envData
    const P = e?.settings.plot
    const ext = P ? Math.max(P.x1 - P.x0, P.y1 - P.y0) : this.span * 2
    const d = ext * 1.15 + 12
    const f = e ? new THREE.Vector3(e.settings.front.x, 0, e.settings.front.y) : this.front
    const side = new THREE.Vector3(-f.z, 0, f.x)
    this.camera.position.set(f.x * d * 0.8 + side.x * d * 0.5, d * 0.72, f.z * d * 0.8 + side.z * d * 0.5)
    this.controls.target.set(0, 0, 0)
    this.controls.update()
    this.lastTouch = performance.now()
  }

  /** room labels on/off (the studio hides them while editing surroundings) */
  showLabels(on: boolean) { this.labelsEl.style.visibility = on ? '' : 'hidden' }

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
      // every walk starts on the ground floor
      const g0 = levelsGround(this.levelY)
      this.walkLevel = g0
      this.solids = this.levelSolids.get(g0) ?? this.solids
      this.footY = this.levelY.get(g0) ?? 0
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
    const sig = { signal: this.abort.signal }
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'walk') return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.code === 'Escape') return this.setMode('orbit')
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault()
      this.keys.add(e.code)
    }, sig)
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), sig)
    window.addEventListener('blur', () => this.keys.clear(), sig)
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
      // slide along walls: try both axes, then each alone (a step too high is a wall too)
      if (!this.hits(pos.x + dx, pos.z + dz)) { pos.x += dx; pos.z += dz }
      else if (!this.hits(pos.x + dx, pos.z)) pos.x += dx
      else if (!this.hits(pos.x, pos.z + dz)) pos.z += dz
      const foot = this.floorAt(pos.x, pos.z)
      this.footY = foot
      // reaching the top of a stair puts you on the floor above; going down, on the floor below
      const lvY = this.levelY.get(this.walkLevel) ?? 0
      for (const [li, y] of this.levelY) {
        if (y > lvY + 0.01 && foot > y - 0.3 && y <= foot + 0.3) this.setWalkLevel(li)
        else if (y < lvY - 0.01 && foot < lvY - 0.3 && foot >= y - 0.01) this.setWalkLevel(li)
      }
      const onGround = this.walkLevel === levelsGround(this.levelY)
      pos.y = EYE + (this.onStep(pos.x, pos.z) !== null || !onGround ? foot : this.envOn ? this.env.groundAt(pos.x - this.origin.x, pos.z - this.origin.z) + foot : foot)
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    }
    if (this.envOn) {
      this.env.tick(dt, this.camera, this.origin)
      if (this.selBox.visible && this.selected?.kind === 'object') this.updateSelBox()
      this.scaleHandles()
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

  /** height of the top of the step under (x, z), or null */
  private onStep(x: number, z: number): number | null {
    let best: number | null = null
    for (const st of this.stepsWorld) if (inPoly(x, z, st.poly) && (best === null || st.y > best)) best = st.y
    return best
  }

  /** the floor under the walker's feet: a step, else the level they're on */
  private floorAt(x: number, z: number) {
    const step = this.onStep(x, z)
    return step ?? (this.levelY.get(this.walkLevel) ?? 0)
  }

  private footY = 0
  private setWalkLevel(li: number) {
    if (li === this.walkLevel) return
    this.walkLevel = li
    this.solids = this.levelSolids.get(li) ?? []
  }

  private hits(x: number, z: number) {
    // a step more than 45 cm above the feet blocks like a wall
    const step = this.onStep(x, z)
    if (step !== null && step - this.footY > 0.45) return true
    const ground = this.walkLevel === levelsGround(this.levelY)
    for (const q of this.envOn && ground ? [...this.solids, ...this.envSolids] : this.solids) {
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

  /** Binary glTF of the model (no underlay), with the surroundings when they are showing. */
  exportGLB(): Promise<ArrayBuffer> {
    const copy = this.model.clone(true)
    copy.children = copy.children.filter((c) => !((c as THREE.Mesh).material instanceof THREE.MeshBasicMaterial))
    copy.name = 'Building'
    const parts: THREE.Object3D[] = [copy]
    const restore = this.envOn ? this.env.exportPrep() : null
    if (restore) parts.push(this.env.root)
    return new Promise<ArrayBuffer>((res, rej) => new GLTFExporter().parse(parts, (r) => res(r as ArrayBuffer), (e) => rej(e), { binary: true }))
      .finally(() => restore?.())
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.gizmo.detach()
    this.gizmo.dispose()
    this.env.dispose()
    this.atmo.dispose()
    disposeAssets()
    disposePeople()
    this.abort.abort()
    this.ro.disconnect()
    this.controls.dispose()
    this.envMap?.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
    this.labelsEl.remove()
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
  // corrugated iron sheet (mabati), charcoal, ridges running down the slope
  const corrugated = canvasTex((g, n) => {
    const grd = g.createLinearGradient(0, 0, n, 0)
    for (let i = 0; i <= 8; i++) grd.addColorStop(i / 8, i % 2 ? '#3d434b' : '#5a626c')
    g.fillStyle = grd
    g.fillRect(0, 0, n, n)
  })
  const wood = canvasTex((g, n) => {
    const cols = ['#b98a5e', '#c49668', '#ad7f55', '#bf9063', '#b58658', '#c79b6c']
    const rows = 6
    for (let r = 0; r < rows; r++) {
      const off = (r * 0.37 * n) % n
      // planks from one width left of the row offset, so every row is fully covered
      for (let k = -2; k < 3; k++) {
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
    roof: std({ map: corrugated, color: 0xffffff, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
    gable: std({ color: 0xf4f2ec, roughness: 0.92, side: THREE.DoubleSide }),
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
    plant: std({ color: 0x3f7a45, roughness: 0.9 }),
  }
}
type Mats = ReturnType<typeof makeMaterials>

// ---------------------------------------------------------------------------
// Furniture

interface Zone { x: number; y: number; w: number; h: number; type: RoomType; name: string }
interface Blocker { x: number; z: number; r: number; tallOnly: boolean }
interface Item { u: number; v: number; su: number; sv: number; h: number; mat: keyof Mats | 'glass'; y0?: number; key?: boolean }

/**
 * Where furniture goes: each room's largest rectangle, or — in an open-plan space with several
 * names (living + dining) — that rectangle split between the names along its long side.
 */
function furnitureZones(p: Level, rooms: Room[]): Zone[] {
  const zones: Zone[] = []
  // 10 cm cells (plan units are metres)
  const cell = 0.1
  for (const r of rooms) {
    const big = r.rects.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), r.rects[0])
    if (!big) continue
    const inside = p.labels.filter((l) => inRoom(r, l.p))
    const named = inside.filter((l) => l.type !== 'corridor' && l.type !== 'other')
    if (named.length < 2) {
      zones.push({ ...big, type: r.type, name: r.name })
      continue
    }
    // open plan: grid over the room; each cell belongs to its nearest name (corridors count as sites
    // so the zones stop short of them); grow the biggest rectangle around each name inside its cells
    const { x0, y0, x1, y1 } = r.bbox
    const W = Math.max(1, Math.ceil((x1 - x0) / cell)), H = Math.max(1, Math.ceil((y1 - y0) / cell))
    if (W * H > 600_000) { zones.push({ ...big, type: r.type, name: r.name }); continue }
    const own = new Int16Array(W * H).fill(-1)
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell
      if (!inRoom(r, { x, y })) continue
      let bi = -1, bd = Infinity
      inside.forEach((l, k) => { const d = (l.p.x - x) ** 2 + (l.p.y - y) ** 2; if (d < bd) { bd = d; bi = k } })
      own[j * W + i] = bi
    }
    for (const l of named) {
      const k = inside.indexOf(l)
      let i0 = Math.min(W - 1, Math.max(0, Math.floor((l.p.x - x0) / cell))), j0 = Math.min(H - 1, Math.max(0, Math.floor((l.p.y - y0) / cell)))
      if (own[j0 * W + i0] !== k) continue
      let i1 = i0, j1 = j0
      const colOk = (i: number) => { for (let j = j0; j <= j1; j++) if (own[j * W + i] !== k) return false; return true }
      const rowOk = (j: number) => { for (let i = i0; i <= i1; i++) if (own[j * W + i] !== k) return false; return true }
      let grew = true
      while (grew) {
        grew = false
        if (i0 > 0 && colOk(i0 - 1)) { i0--; grew = true }
        if (i1 < W - 1 && colOk(i1 + 1)) { i1++; grew = true }
        if (j0 > 0 && rowOk(j0 - 1)) { j0--; grew = true }
        if (j1 < H - 1 && rowOk(j1 + 1)) { j1++; grew = true }
      }
      zones.push({ x: x0 + i0 * cell, y: y0 + j0 * cell, w: (i1 - i0 + 1) * cell, h: (j1 - j0 + 1) * cell, type: l.type, name: l.name })
    }
  }
  return zones
}

/** Doors need their swing clear; windows need tall pieces kept away. */
function blockersOf(p: Level, X: (v: number) => number, Z: (v: number) => number, s: number): Blocker[] {
  const out: Blocker[] = []
  for (const w of p.walls) {
    const L = len(w)
    if (L < 1) continue
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
    for (const o of w.openings) {
      const px = w.a.x + ux * o.at, py = w.a.y + uy * o.at
      out.push(o.kind === 'door'
        ? { x: X(px), z: Z(py), r: o.w * s * 0.95 + 0.05, tallOnly: false }
        : { x: X(px), z: Z(py), r: (o.w * s) / 2 + 0.35, tallOnly: true })
    }
  }
  return out
}

/** Furniture for one zone, in zone-local units: u along the long side, v across, from the centre. */
function layout(type: RoomType, name: string, LU: number, LV: number): Item[] {
  const e = 0.1
  const items: Item[] = []
  const put = (u: number, v: number, su: number, sv: number, h: number, mat: Item['mat'], y0 = 0) => items.push({ u, v, su, sv, h, mat, y0 })
  const area = LU * LV
  if (/laundry|dobi|utility/i.test(name) && LU >= 1.2 && LV >= 1) {
    const x = -LU / 2 + e + 0.32
    put(x, -LV / 2 + e + 0.32, 0.6, 0.6, 0.85, 'white')
    put(x + 0.66, -LV / 2 + e + 0.32, 0.6, 0.6, 0.85, 'white')
    if (LU > 1.9) put(x + 1.3, -LV / 2 + e + 0.27, 0.55, 0.5, 0.88, 'steel')
    return items
  }
  switch (type) {
    case 'bedroom': {
      if (LU < 2.2 || LV < 2) return items
      const double = area >= 10 && LV >= 2.6
      const bw = double ? 1.6 : 1.0
      const bu = -LU / 2 + e + 1.05
      put(bu, 0, 2.05, bw, 0.32, 'timber')
      put(bu + 0.05, 0, 1.9, bw - 0.1, 0.18, 'linen', 0.32)
      put(-LU / 2 + e + 0.05, 0, 0.08, bw + 0.1, 1.0, 'timber')
      put(bu + 0.55, 0, 0.9, bw - 0.08, 0.06, double ? 'fabric' : 'fabricWarm', 0.5)
      for (const sv of double ? [-1, 1] : [1]) put(-LU / 2 + e + 0.25, sv * (bw / 2 + 0.3), 0.42, 0.42, 0.5, 'timber')
      if (LV >= 2.6 && LU >= 3) put(LU / 2 - e - 0.3, 0, 0.58, Math.min(1.8, LV - 1.2), 2.1, 'white')
      else if (LU >= 3.2) put(LU / 2 - e - 0.25, -LV / 2 + e + 0.5, 0.45, 1.0, 0.75, 'timber')
      if (area >= 12) put(bu + 1.6, 0, 1.6, 2.0, 0.01, 'rug')
      break
    }
    case 'living': {
      if (LU < 2.8 || LV < 2.4) return items
      const sw = Math.min(2.4, LU - 1.4)
      put(0, LV / 2 - e - 0.45, sw, 0.9, 0.42, 'fabric')
      put(0, LV / 2 - e - 0.1, sw, 0.2, 0.82, 'fabric')
      if (LU > 4) {
        put(-sw / 2 - 0.45, LV / 2 - e - 1.2, 0.9, 1.6, 0.42, 'fabric')
        put(-sw / 2 - 0.8, LV / 2 - e - 1.2, 0.2, 1.6, 0.82, 'fabric')
      }
      put(0, 0.1, Math.min(2.8, LU - 0.8), Math.min(2, LV - 1.6), 0.01, 'rug')
      put(0, 0.2, 1.1, 0.6, 0.4, 'timber')
      put(0, -LV / 2 + e + 0.22, Math.min(1.9, LU - 1), 0.42, 0.5, 'dark')
      put(0, -LV / 2 + e + 0.06, 1.3, 0.05, 0.75, 'dark', 0.75)
      if (LU > 4.2) put(LU / 2 - e - 0.5, 0.2, 0.85, 0.85, 0.42, 'fabricWarm')
      if (LU > 3.5) put(LU / 2 - e - 0.25, LV / 2 - e - 0.25, 0.35, 0.35, 1.1, 'plant')
      break
    }
    case 'dining': {
      if (LU < 2.2 || LV < 2) return items
      const seats = LU >= 3 ? 3 : 2
      const tl = seats === 3 ? 1.8 : 1.2
      put(0, 0, tl, 0.95, 0.05, 'timber', 0.72)
      for (const su of [-tl / 2 + 0.08, tl / 2 - 0.08]) for (const sv of [-0.38, 0.38]) put(su, sv, 0.06, 0.06, 0.72, 'dark')
      const step = tl / seats
      for (let i = 0; i < seats; i++) for (const sv of [-1, 1]) {
        const su = -tl / 2 + step * (i + 0.5)
        put(su, sv * 0.72, 0.44, 0.42, 0.45, 'fabricWarm')
        put(su, sv * 0.93, 0.44, 0.05, 0.9, 'fabricWarm')
      }
      break
    }
    case 'kitchen': {
      if (LU < 1.8 || LV < 1.5) return items
      // cabinets in 60 cm modules, so a door or window only removes the module in its way
      const run = Math.min(LU - 2 * e - 0.75, 4.2)
      const n = Math.max(1, Math.floor(run / 0.6))
      const start = -LU / 2 + e + 0.75
      for (let i = 0; i < n; i++) {
        const u = start + 0.3 + i * 0.6
        put(u, LV / 2 - e - 0.3, 0.6, 0.6, 0.88, 'white')
        put(u, LV / 2 - e - 0.3, 0.6, 0.62, 0.04, 'dark', 0.88)
        put(u, LV / 2 - e - 0.17, 0.6, 0.35, 0.7, 'white', 1.5)
        if (i === 1) put(u, LV / 2 - e - 0.3, 0.5, 0.45, 0.02, 'steel', 0.92)
      }
      put(-LU / 2 + e + 0.36, LV / 2 - e - 0.36, 0.7, 0.7, 1.85, 'steel')
      if (LV > 3 && LU > 2.8) put(0.2, -0.3, Math.min(1.6, LU - 1.6), 0.8, 0.9, 'timber')
      break
    }
    case 'bath': {
      if (LU < 1.3 || LV < 1.1) return items
      const sh = Math.min(0.9, LV - 0.3)
      put(-LU / 2 + e + sh / 2, -LV / 2 + e + sh / 2, sh, sh, 0.06, 'white')
      put(-LU / 2 + e + sh / 2, -LV / 2 + e + sh / 2, sh, sh, 1.9, 'glass', 0.06)
      put(LU / 2 - e - 0.3, -LV / 2 + e + 0.25, 0.38, 0.5, 0.42, 'white')
      put(LU / 2 - e - 0.3, -LV / 2 + e + 0.08, 0.4, 0.18, 0.8, 'white')
      put(LU / 2 - e - 0.35, LV / 2 - e - 0.22, 0.55, 0.42, 0.85, 'white')
      break
    }
    case 'office': {
      if (LU < 1.8 || LV < 1.6) return items
      put(0, -LV / 2 + e + 0.35, 1.4, 0.7, 0.05, 'timber', 0.72)
      for (const su of [-0.65, 0.65]) put(su, -LV / 2 + e + 0.35, 0.05, 0.65, 0.72, 'dark')
      put(0, -LV / 2 + e + 1.0, 0.55, 0.55, 0.48, 'dark')
      put(LU / 2 - e - 0.2, 0.3, 0.35, 1.2, 1.9, 'timber')
      break
    }
    case 'garage': {
      if (LU < 5 || LV < 2.6) return items
      put(0, 0, 4.4, 1.8, 0.75, 'car', 0.18)
      put(-0.2, 0, 2.3, 1.62, 0.55, 'car', 0.9)
      put(-0.2, 0, 2.2, 1.64, 0.45, 'glass', 0.95)
      for (const su of [-1.4, 1.4]) for (const sv of [-0.82, 0.82]) put(su, sv, 0.64, 0.24, 0.64, 'dark')
      break
    }
    case 'store': {
      if (LU < 1 || LV < 0.9) return items
      put(0, -LV / 2 + e + 0.2, Math.min(LU - 2 * e, 2.4), 0.4, 1.9, 'timber')
      if (LV > 1.6) put(0, LV / 2 - e - 0.2, Math.min(LU - 2 * e, 2.4), 0.4, 1.9, 'timber')
      break
    }
  }
  // the main piece (bed, sofa, table, desk, car) anchors the set: without it, nothing goes in
  if (items.length && ['bedroom', 'living', 'dining', 'office', 'garage'].includes(type)) items[0].key = true
  if (type === 'dining') { const t = items.find((i) => i.h === 0.05); if (t) { items[0].key = false; t.key = true } }
  return items
}

/** Lay out a zone, trying the four mirrorings; keep the one that blocks the fewest doors and windows. */
function furnish(group: THREE.Group, z: Zone, X: (v: number) => number, Z: (v: number) => number, s: number, m: Mats, blockers: Blocker[], elevation = 0) {
  const W = z.w * s, D = z.h * s
  const cx = X(z.x + z.w / 2), cz = Z(z.y + z.h / 2)
  const alongX = W >= D
  const LU = alongX ? W : D, LV = alongX ? D : W
  const items = layout(z.type, z.name, LU, LV)
  if (!items.length) return
  type V = { fu: number; fv: number; du: number; dv: number }
  const world = (it: Item, t: V) => {
    const u = it.u * t.fu + t.du, v = it.v * t.fv + t.dv
    return alongX ? { x: cx + u, z: cz + v, sx: it.su, sz: it.sv } : { x: cx + v, z: cz + u, sx: it.sv, sz: it.su }
  }
  const fits = (t: V) => items.every((it) => Math.abs(it.u * t.fu + t.du) + it.su / 2 <= LU / 2 + 1e-6 && Math.abs(it.v * t.fv + t.dv) + it.sv / 2 <= LV / 2 + 1e-6)
  const hits = (it: Item, t: V) => {
    if (it.h < 0.05) return false // rugs can lie anywhere
    const w = world(it, t)
    return blockers.some((b) => {
      if (b.tallOnly && it.h + (it.y0 ?? 0) < 1.2) return false
      const dx = Math.max(Math.abs(b.x - w.x) - w.sx / 2, 0), dz = Math.max(Math.abs(b.z - w.z) - w.sz / 2, 0)
      return dx * dx + dz * dz < b.r * b.r
    })
  }
  // try mirrorings and small slides; prefer layouts that keep the main piece, block least, move least
  let best: { t: V; cost: number } | null = null
  for (const fu of [1, -1]) for (const fv of [1, -1]) for (const du of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) for (const dv of [0, 0.3, -0.3]) {
    const t = { fu, fv, du, dv }
    if ((du || dv) && !fits(t)) continue
    let cost = Math.abs(du) * 0.05 + Math.abs(dv) * 0.05
    for (const it of items) if (hits(it, t)) cost += it.key ? 100 : it.su * it.sv
    if (!best || cost < best.cost - 1e-6) best = { t, cost }
  }
  if (!best || best.cost >= 100) return // the main piece can't go anywhere: leave the room empty
  // one group per room, so it can step aside when real furniture is placed there
  const zone = new THREE.Group()
  zone.name = `furniture ${z.name}`
  const xa = X(z.x), xb = X(z.x + z.w), za = Z(z.y), zb = Z(z.y + z.h)
  zone.userData.furnZone = { x0: Math.min(xa, xb), z0: Math.min(za, zb), x1: Math.max(xa, xb), z1: Math.max(za, zb), y: elevation }
  group.add(zone)
  for (const it of items) {
    if (hits(it, best.t)) continue
    const w = world(it, best.t)
    const g = box(w.sx, it.h, w.sz, w.x, (it.y0 ?? 0) + it.h / 2 + 0.03, w.z, 0)
    const mesh = new THREE.Mesh(g, it.mat === 'glass' ? m.glass : (m[it.mat] as THREE.Material))
    mesh.castShadow = it.mat !== 'glass' && it.mat !== 'rug'
    mesh.receiveShadow = true
    zone.add(mesh)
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

/** point in polygon on the x/z plane */
function inPoly(x: number, z: number, poly: { x: number; z: number }[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside
  }
  return inside
}

/** the lowest level among those built */
function levelsGround(levelY: Map<number, number>) {
  let best = 0, y = Infinity
  for (const [li, v] of levelY) if (v < y) { y = v; best = li }
  return best
}

