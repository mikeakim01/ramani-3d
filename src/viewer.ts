import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import type { Handle } from './env/handles'
import { assetById } from './env/catalog'
import { externalWalls, footprintRings, levelBelow, levelsByHeight, pointInRing, SLAB, stairShape, storeyRise, underlayOf } from './build/levels'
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
import { finishOf, floorKey, type Finish, type FinishId, type FloorSpec } from './finish'
import type { Railing, Void } from './model'
import { chosenFloor, facadeOf, floorMatOf, type Facade, type FloorMat, type Palette, type RoofMat } from './palette'
import type { Wall } from './types'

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
  private tall = 3
  private spawn = new THREE.Vector3()
  private yaw = 0
  private pitch = 0
  private keys = new Set<string>()
  readonly walkInput = { f: 0, b: 0, l: 0, r: 0, tl: 0, tr: 0 }
  mode: 'orbit' | 'walk' = 'orbit'
  onModeChange?: (m: 'orbit' | 'walk') => void
  private matsCache = new Map<FinishId, Mats>()
  private mats: Mats = this.matsFor('classic')
  private matsFor(id: FinishId): Mats {
    let m = this.matsCache.get(id)
    if (!m) { m = makeMaterials(finishOf(id)); this.matsCache.set(id, m) }
    return m
  }

  // ---- house colours and finishing materials
  private palKey = ''
  private pal: PalMats | null = null
  private palFor(pal: Palette, wall: string): PalMats {
    const key = JSON.stringify(pal) + wall
    if (this.pal && this.palKey === key) return this.pal
    this.pal?.dispose()
    this.pal = makePalMats(pal, wall)
    this.palKey = key
    return this.pal
  }
  private floorMats = new Map<FloorMat, THREE.Material>()
  private floorMat(id: FloorMat) {
    let m = this.floorMats.get(id)
    if (!m) {
      const spec = floorMatOf(id)!.spec
      m = new THREE.MeshStandardMaterial({ map: floorTex(spec, id.length * 13 + 5), roughness: spec.rough })
      this.floorMats.set(id, m)
    }
    return m
  }

  // ---- cutaway: the roof lifts off and the walls drop to waist height
  /** 0: whole building, 1: cut open */
  private cutT = 0
  private cutTarget = 0
  private cutPlanes: { plane: THREE.Plane; base: number; top: number }[] = []
  private clipMats: THREE.Material[] = []
  private roofObj: THREE.Object3D | null = null
  private roofMats: THREE.Material[] = []
  private ceilingObjs: THREE.Object3D[] = []
  /** height the walls are cut at, above each floor, m */
  static readonly CUT = 1.15
  onCutawayDone?: (on: boolean) => void
  get cutaway() { return this.cutTarget === 1 }
  /** open the building up (the roof lifts away, the walls drop to waist height), or close it again */
  setCutaway(on: boolean, animate = true) {
    this.cutTarget = on ? 1 : 0
    if (!animate) { this.cutT = this.cutTarget; this.applyCut() }
  }
  private applyCut() {
    const t = this.cutT
    const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
    const roofT = ease(t / 0.5), wallT = ease((t - 0.3) / 0.7)
    for (const c of this.cutPlanes) c.plane.constant = c.base + (wallT > 0 ? c.top + 0.6 + (Viewer.CUT - c.top - 0.6) * wallT : 1e5)
    if (this.roofObj) {
      this.roofObj.position.y = roofT * (this.span * 0.35 + 3)
      this.roofObj.visible = roofT < 0.999
      for (const m of this.roofMats) { m.opacity = 1 - roofT; m.transparent = roofT > 0; m.depthWrite = roofT < 0.5 }
    }
    for (const o of this.ceilingObjs) o.visible = wallT <= 0
  }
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
    this.renderer.localClippingEnabled = true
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
    const { r, b } = this.inset
    // a panel over part of the view: centre the model in the part left showing
    if (r || b) {
      this.camera.aspect = (w + r) / (h + b)
      this.camera.setViewOffset(w + r, h + b, r, b, w, h)
    } else {
      this.camera.aspect = w / h
      this.camera.clearViewOffset()
    }
    this.camera.updateProjectionMatrix()
  }
  private inset = { r: 0, b: 0 }
  /** keep the model clear of a panel on the right (r) or a sheet along the bottom (b), px */
  setInset(r: number, b: number) {
    this.inset = { r: Math.max(0, r), b: Math.max(0, b) }
    this.resize()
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
    this.clipMats.forEach((m) => m.dispose())
    this.clipMats = []
    this.cutPlanes = []
    this.roofMats.forEach((m) => m.dispose())
    this.roofMats = []
    this.roofObj = null
    this.ceilingObjs = []
    const fin = finishOf(p.finish)
    this.mats = this.matsFor(fin.id)
    const pm = p.palette ? this.palFor(p.palette, fin.wall) : null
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
    // tall buildings: frame their height too, and look at their middle
    const tall = Math.max(...order.map((i) => p.levels[i].elevation + p.levels[i].wallHeight))
    this.tall = tall
    this.center.set(0, Math.max(0, tall * 0.42 - 1.2), 0)
    let entranceLabel: THREE.Vector3 | null = null
    this.spawnYaw = null
    this.front.set(0.45, 0, 1).normalize()
    const show = (li: number) => o.upTo === undefined || p.levels[li].elevation <= p.levels[o.upTo].elevation + 0.01

    const buildLevel = (li: number, lvRooms: Room[], target: THREE.Group) => {
    const lv = p.levels[li]
    const H = lv.wallHeight
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e5)
    this.cutPlanes.push({ plane, base: lv.elevation, top: Math.max(H, ...lv.walls.map((w) => w.h ?? 0)) })
    const clipCache = new Map<THREE.Material, THREE.Material>()
    const clip = (m: THREE.Material) => {
      let c = clipCache.get(m)
      if (!c) { c = m.clone(); c.clippingPlanes = [plane]; c.clipShadows = true; clipCache.set(m, c); this.clipMats.push(c) }
      return c
    }
    const railG: THREE.BufferGeometry[] = []
    const railGlassG: THREE.BufferGeometry[] = []
    // the outside faces of outside walls take the facade (or feature) finish
    const outerG: THREE.BufferGeometry[] = []
    const extIds = pm ? new Set(externalWalls(lv.walls).map((w) => w.id)) : new Set<string>()
    const rings = pm ? footprintRings(lv.walls) : []
    const ground0 = levelsByHeight(p).filter((i) => p.levels[i].walls.length)[0]
    const featureHere = !!pm?.accent && (p.palette!.accentOn === 'ground' ? li === ground0 : li !== ground0)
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
        const H = w.h ?? lv.wallHeight
        // which face is outside: +1 the left of a→b, -1 the right, 0 an inside wall
        let outSide = 0
        if (pm && extIds.has(w.id)) {
          const L0 = len(w) || 1, nx = -(w.b.y - w.a.y) / L0, ny = (w.b.x - w.a.x) / L0
          const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2, d = w.t / 2 + 0.3
          const inL = rings.some((r) => pointInRing({ x: mx + nx * d, y: my + ny * d }, r))
          const inR = rings.some((r) => pointInRing({ x: mx - nx * d, y: my - ny * d }, r))
          outSide = !inL ? 1 : !inR ? -1 : 0
        }
        const ax = X(w.a.x), az = Z(w.a.y)
        const th = Math.atan2(Z(w.b.y) - az, X(w.b.x) - ax)
        const c = Math.cos(th), sn = Math.sin(th)
        const at = (u: number, v = 0) => ({ x: ax + c * u - sn * v, z: az + sn * u + c * v })
        const piece = (u0: number, u1: number, yA: number, yB: number, block: boolean) => {
          if (u1 - u0 < 0.01 || yB - yA < 0.01) return
          const m = at((u0 + u1) / 2)
          const g = box(u1 - u0, yB - yA, t, m.x, (yA + yB) / 2, m.z, -th)
          if (!pm) wallG.push(g)
          else {
            // split off the outside face (box groups: 4 is +z, the left of a→b; 5 is -z)
            const [rest, face] = splitFace(g, outSide === 1 ? 4 : outSide === -1 ? 5 : -1)
            wallG.push(rest)
            if (face) { facadeUV(face, c, sn, (featureHere ? pm.accentTile : pm.tile)); outerG.push(face) }
          }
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
      if (!gs.length) return null
      const mesh = new THREE.Mesh(mergeGeometries(gs), m)
      mesh.castShadow = cast
      mesh.receiveShadow = true
      target.add(mesh)
      gs.forEach((g) => g.dispose())
      return mesh
    }
    // walls and what is in them can be cut away; the cut shows as a solid red section
    const walls = add(wallG, clip(pm ? pm.inner : this.mats.wall))
    const outer = add(outerG, clip(pm ? (featureHere ? pm.accent! : pm.outer) : this.mats.wall))
    for (const wm of [walls, outer]) if (wm) {
      const sec = new THREE.Mesh(wm.geometry, clip(this.mats.section))
      sec.name = 'section'
      target.add(sec)
    }
    add(capG, clip(this.mats.cap))
    add(frameG, clip(pm ? pm.frame : this.mats.frame))
    add(doorG, clip(this.mats.door))
    add(glassG, clip(this.mats.glass), false)
    add(mainDoorG, clip(pm ? pm.door : this.mats.mainDoor))
    add(entryG, this.mats.slab)
    add(canopyG, clip(this.mats.cap))
    add(glowG, clip(this.mats.glow), false)
    add(matG, this.mats.dark, false)

    // floors per room type, world-space UVs so patterns line up across tiles
    const voids = lv.voids ?? []
    const finOfRoom = (r: Room) => lv.labels.find((l) => l.id === r.labelId)?.finish ?? fin.id
    const byType = new Map<string, { gs: THREE.BufferGeometry[]; m: THREE.Material }>()
    for (const r of lvRooms) {
      const rm = this.matsFor(finOfRoom(r))
      const chosen = chosenFloor(p.palette, lv.labels.find((l) => l.id === r.labelId), r.type, r.name)
      const fm = chosen ? this.floorMat(chosen) : rm.floor(r.type, r.name)
      const tile = chosen ? floorMatOf(chosen)!.spec.tile : rm.floorTile(r.type, r.name)
      const key = `${fm.uuid}`
      for (const q0 of r.rects) for (const q of minusVoids(q0, voids)) {
        const g = box(q.w * s, 0.03, q.h * s, X(q.x + q.w / 2), 0.015, Z(q.y + q.h / 2), 0)
        worldUV(g, tile)
        if (!byType.has(key)) byType.set(key, { gs: [], m: fm })
        byType.get(key)!.gs.push(g)
      }
    }
    for (const { gs, m } of byType.values()) add(gs, m, false)

    // double-height voids: a railing on every side not against a wall
    for (const v of voids) {
      const kind = v.rail ?? 'steel'
      const P = [{ x: v.x, y: v.y }, { x: v.x + v.w, y: v.y }, { x: v.x + v.w, y: v.y + v.h }, { x: v.x, y: v.y + v.h }]
      for (let k = 0; k < 4; k++) {
        const a = P[k], b = P[(k + 1) % 4]
        if (alongWall(a, b, lv.walls)) continue
        if (kind !== 'none') railing({ x: X(a.x), z: Z(a.y), y: 0 }, { x: X(b.x), z: Z(b.y), y: 0 }, kind, railG, railGlassG)
        solids.push(segSolid(X(a.x), Z(a.y), X(b.x), Z(b.y)))
      }
    }

    // stairs up from this floor: solid concrete steps, and walkable
    const rise = storeyRise(p, li)
    const stepG: THREE.BufferGeometry[] = []
    const treadG: THREE.BufferGeometry[] = []
    for (const st of lv.stairs ?? []) {
      const sh = stairShape(st, rise)
      for (const q of sh.steps) {
        const pts = q.corners.map((c) => new THREE.Vector2(X(c.x), -Z(c.y)))
        // open stairs: a 5 cm timber tread at each step's height; solid: concrete from the floor up
        const open = st.open && q.top > 0.06
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: open ? 0.05 : q.top, bevelEnabled: false })
        g.rotateX(-Math.PI / 2)
        if (open) g.translate(0, q.top - 0.05, 0)
        ;(open ? treadG : stepG).push(g)
        this.stepsWorld.push({ level: li, poly: q.corners.map((c) => ({ x: X(c.x), z: Z(c.y) })), y: lv.elevation + q.top })
      }
      if (st.rail && st.rail !== 'none') {
        // a sloping handrail with balusters along each open side of each flight
        const sides = new Map<string, { a: THREE.Vector3; b: THREE.Vector3 }[]>()
        sh.steps.forEach((q) => {
          const c = q.corners
          for (const [i, j] of [[0, 1], [2, 3]] as const) {
            if (alongWall(c[i], c[j], lv.walls)) continue
            const dx = c[j].x - c[i].x, dy = c[j].y - c[i].y
            const key = `${Math.round(Math.atan2(dy, dx) * 10)}:${i}`
            const e = { a: new THREE.Vector3(X(c[i].x), q.top, Z(c[i].y)), b: new THREE.Vector3(X(c[j].x), q.top, Z(c[j].y)) }
            if (!sides.has(key)) sides.set(key, [])
            sides.get(key)!.push(e)
          }
        })
        for (const edges of sides.values()) stairRail(edges, st.rail, railG, railGlassG)
      }
    }
    add(stepG, this.mats.slab)
    add(treadG, this.mats.tread)
    // the stair coming up from the floor below: guard its hole, except where it arrives and along walls
    const below = levelBelow(p, li)
    if (below !== undefined) for (const st of p.levels[below].stairs ?? []) {
      if (!st.rail || st.rail === 'none') continue
      const sh = stairShape(st, storeyRise(p, below))
      const end = sh.path[sh.path.length - 1]
      const ring = sh.outline
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], b = ring[(k + 1) % ring.length]
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
        if (Math.hypot(mx - end.x, my - end.y) < st.width * 0.75 || alongWall(a, b, lv.walls)) continue
        railing({ x: X(a.x), z: Z(a.y), y: 0 }, { x: X(b.x), z: Z(b.y), y: 0 }, st.rail, railG, railGlassG)
        solids.push(segSolid(X(a.x), Z(a.y), X(b.x), Z(b.y)))
      }
    }
    add(railG, this.mats.rail)
    add(railGlassG, this.mats.glass, false)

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
      const wallSegs = lv.walls.map((w) => ({ ax: X(w.a.x), az: Z(w.a.y), bx: X(w.b.x), bz: Z(w.b.y) }))
      // nothing stands over a void
      for (const v of voids) for (let x = v.x + 0.2; x < v.x + v.w; x += 0.4) for (let y = v.y + 0.2; y < v.y + v.h; y += 0.4) blockers.push({ x: X(x), z: Z(y), r: 0.3, tallOnly: false })
      for (const z of furnitureZones(lv, lvRooms)) {
        const zf = finishOf(z.finish ?? fin.id)
        const zone = furnish(target, z, X, Z, s, this.matsFor(zf.id), blockers, lv.elevation, zf, H, wallSegs)
        // lights on the ceiling: cove strips, track spots, a ring light
        if (!voids.some((v) => overlaps(v, z))) {
          const fit = fittings(z, X, Z, s, this.matsFor(zf.id), zf, H)
          if (fit) { (zone ?? target).add(fit); this.ceilingObjs.push(fit) }
        }
        zone?.traverse((o) => { if (o.userData.ceiling) this.ceilingObjs.push(o) })
      }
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
        for (const v of lv.voids ?? []) holes.push([{ x: v.x, y: v.y }, { x: v.x + v.w, y: v.y }, { x: v.x + v.w, y: v.y + v.h }, { x: v.x, y: v.y + v.h }])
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
        const rm = pm
          ? { roof: pm.roof.clone(), wall: pm.gable.clone(), fascia: pm.frame.clone() }
          : { roof: this.mats.roof.clone(), wall: this.mats.gable.clone(), fascia: this.mats.wall.clone() }
        this.roofMats.push(rm.roof, rm.wall, rm.fascia)
        const roof = buildRoof(rects, o.roof, H, rm, o.roofOpts)
        roof.visible = o.upTo === undefined || o.upTo === top
        const holder = new THREE.Group()
        holder.name = 'roof'
        holder.add(roof)
        g.add(holder)
        if (roof.visible) this.roofObj = holder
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
    this.applyCut()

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
    const sp = Math.max(this.span, this.tall * 1.4)
    const d = (sp * 0.95 + 2.5) * (aspect < 1.25 ? Math.min(2.4, (1.25 / aspect) ** 0.9) : 1)
    const f = this.front, side = new THREE.Vector3(-f.z, 0, f.x)
    this.camera.position.set(f.x * d * 0.95 + side.x * d * 0.45, d * 0.75 + this.center.y * 0.5, f.z * d * 0.95 + side.z * d * 0.45)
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
    const raw = (now - this.last) / 1000
    const dt = Math.min(0.05, raw)
    this.last = now
    if (this.cutT !== this.cutTarget) {
      // by the clock, so the cut takes 1.8 s however slowly frames come
      const step = Math.min(0.3, raw) / 1.8
      this.cutT = this.cutTarget > this.cutT ? Math.min(this.cutTarget, this.cutT + step) : Math.max(this.cutTarget, this.cutT - step)
      this.applyCut()
      if (this.cutT === this.cutTarget) this.onCutawayDone?.(this.cutTarget === 1)
    }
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

/** a seeded random, so a finish looks the same every time */
function rng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** marble: a soft cloudy base with fine veins, tiling seamlessly */
function marbleTex(base: string, vein: string, seed = 7) {
  return canvasTex((g, n) => {
    const r = rng(seed)
    g.fillStyle = base
    g.fillRect(0, 0, n, n)
    for (let i = 0; i < 60; i++) {
      const x = r() * n, y = r() * n, rad = 20 + r() * 70
      for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
        const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad)
        grd.addColorStop(0, `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`)
        grd.addColorStop(1, 'rgba(0,0,0,0)')
        g.fillStyle = grd
        g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2)
      }
    }
    g.strokeStyle = vein
    g.lineCap = 'round'
    for (let v = 0; v < 9; v++) {
      let x = r() * n, y = r() * n, a = r() * Math.PI
      const pts: [number, number][] = [[x, y]]
      for (let k = 0; k < 40; k++) { a += (r() - 0.5) * 0.7; x += Math.cos(a) * 9; y += Math.sin(a) * 9; pts.push([x, y]) }
      g.lineWidth = v < 3 ? 1.6 : 0.8
      g.globalAlpha = v < 3 ? 0.75 : 0.45
      for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
        g.beginPath()
        pts.forEach(([px, py], k) => (k ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy)))
        g.stroke()
      }
    }
    g.globalAlpha = 1
  }, 512)
}

function floorTex(f: FloorSpec, seed = 3) {
  const r = rng(seed)
  const pick = () => f.colours[Math.floor(r() * f.colours.length)]
  switch (f.kind) {
    case 'marble': return marbleTex(f.colours[0], f.line, seed)
    case 'tile': return canvasTex((g, n) => {
      g.fillStyle = f.colours[0]
      g.fillRect(0, 0, n, n)
      g.fillStyle = f.line
      for (let i = 0; i < 4; i++) { g.fillRect((i * n) / 4, 0, 2, n); g.fillRect(0, (i * n) / 4, n, 2) }
    })
    case 'conc': return canvasTex((g, n) => {
      g.fillStyle = f.colours[0]
      g.fillRect(0, 0, n, n)
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`; g.fillRect(r() * n, r() * n, 3, 3) }
    })
    case 'herring': return canvasTex((g, n) => {
      // chevron columns of short planks, slanting one way then the other
      const cols = 4, rows = 8, cw = n / cols, rh = n / rows
      for (let c = 0; c < cols; c++) {
        const dir = c % 2 ? -1 : 1
        for (let k = -2; k < rows + 2; k++) {
          const x0 = c * cw, y0 = k * rh + (dir < 0 ? cw : 0)
          g.beginPath()
          g.moveTo(x0, y0); g.lineTo(x0 + cw, y0 + dir * cw); g.lineTo(x0 + cw, y0 + dir * cw + rh); g.lineTo(x0, y0 + rh); g.closePath()
          g.fillStyle = pick()
          g.fill()
          g.strokeStyle = f.line
          g.lineWidth = 1.5
          g.stroke()
        }
      }
    }, 512)
    default: return canvasTex((g, n) => {
      // planks in staggered rows (decks: narrower boards with dark gaps)
      const rows = f.kind === 'deck' ? 10 : 6
      for (let row = 0; row < rows; row++) {
        const off = (row * 0.37 * n) % n
        for (let k = -2; k < 3; k++) {
          g.fillStyle = f.colours[(row * 3 + k + 6) % f.colours.length]
          g.fillRect(off + k * n * 0.5, (row * n) / rows, n * 0.5, n / rows)
          g.fillStyle = f.line
          g.fillRect(off + k * n * 0.5, (row * n) / rows, 1.5, n / rows)
        }
        g.fillStyle = f.line
        g.fillRect(0, (row * n) / rows, n, f.kind === 'deck' ? 3 : 1.5)
      }
    })
  }
}

function makeMaterials(f: Finish) {
  // corrugated iron sheet (mabati), charcoal, ridges running down the slope
  const corrugated = canvasTex((g, n) => {
    const grd = g.createLinearGradient(0, 0, n, 0)
    for (let i = 0; i <= 8; i++) grd.addColorStop(i / 8, i % 2 ? '#3d434b' : '#5a626c')
    g.fillStyle = grd
    g.fillRect(0, 0, n, n)
  })
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o })
  const stone = (c: { colour: string; vein?: string }, rough = 0.25, seed = 11) => (c.vein ? std({ map: marbleTex(c.colour, c.vein, seed), roughness: rough }) : std({ color: c.colour, roughness: 0.45 }))
  const floors = new Map<string, THREE.Material>()
  const classic = f.id === 'classic'
  const floorFor = (t: RoomType, name = '') => {
    const key = floorKey(t, name)
    // the classic look keeps its plain floor for unnamed kinds of space
    const k = classic && t === 'other' && key !== 'terrace' ? 'plain' : key
    let m = floors.get(k)
    if (!m) {
      const spec = f.floors[key]
      m = k === 'plain' ? std({ color: 0xe3e0d8, roughness: 0.7 }) : std({ map: floorTex(spec, k.length * 7 + 1), roughness: spec.rough })
      floors.set(k, m)
    }
    return m
  }
  const floorTile = (t: RoomType, name = '') => f.floors[floorKey(t, name)].tile
  return {
    wall: std({ color: f.wall, roughness: 0.92 }),
    cap: std({ color: 0xd40000, roughness: 0.45 }),
    /** the cut through a wall, seen in the cutaway */
    section: new THREE.MeshBasicMaterial({ color: 0xc8102e, side: THREE.BackSide }),
    mainDoor: std({ color: f.mainDoor, roughness: 0.35, metalness: 0.3 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
    frame: std({ color: f.frame, roughness: 0.5, metalness: 0.2 }),
    door: std({ color: f.door, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa8cde6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }),
    slab: std({ color: 0xbfc2bd, roughness: 0.95 }),
    roof: std({ map: corrugated, color: 0xffffff, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
    gable: std({ color: f.wall, roughness: 0.92, side: THREE.DoubleSide }),
    floor: floorFor,
    floorTile,
    fabric: std({ color: f.fabric, roughness: 0.95 }),
    fabricWarm: std({ color: f.fabricWarm, roughness: 0.95 }),
    linen: std({ color: f.linen, roughness: 0.9 }),
    timber: std({ color: f.timber, roughness: 0.6 }),
    white: std({ color: 0xf7f7f5, roughness: 0.3 }),
    dark: std({ color: f.dark, roughness: 0.5 }),
    steel: std({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.6 }),
    rug: std({ color: f.rug, roughness: 1 }),
    car: std({ color: 0x2f5e9e, roughness: 0.35, metalness: 0.4 }),
    plant: std({ color: 0x3f7a45, roughness: 0.9 }),
    cabinet: std({ color: f.cabinet, roughness: classic ? 0.3 : 0.55 }),
    counter: classic ? std({ color: f.counter.colour, roughness: 0.5 }) : stone(f.counter, 0.25, 5),
    island: classic ? std({ color: f.island.colour, roughness: 0.6 }) : stone(f.island, 0.3, 9),
    tread: std({ color: f.tread, roughness: 0.55 }),
    rail: std({ color: f.rail, roughness: 0.4, metalness: 0.5 }),
    shade: std({ color: f.pendants === 'brass' ? 0xb08d57 : f.pendants === 'globe' ? 0xf4efe6 : 0x161618, roughness: 0.35, metalness: f.pendants === 'brass' ? 0.8 : 0.3 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff6e6, emissive: 0xffd9a0, emissiveIntensity: 1.6, roughness: 0.3 }),
    cove: new THREE.MeshBasicMaterial({ color: 0xffd7a1 }),
    islandTop: f.look ? stone(f.look.islandTop, 0.25, 13) : std({ color: f.island.colour, roughness: 0.6 }),
    stool: std({ color: f.look?.stool ?? f.fabric, roughness: 0.6 }),
    /** clear glass globes round a warm bulb */
    glassLamp: new THREE.MeshStandardMaterial({ color: 0xfff4e0, emissive: 0xffc98a, emissiveIntensity: 0.35, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false }),
    flame: new THREE.MeshBasicMaterial({ color: 0xff8a2a }),
    pot: std({ color: 0x1c1c1e, roughness: 0.5 }),
  }
}
type Mats = ReturnType<typeof makeMaterials>

// ---------------------------------------------------------------------------
// Furniture

interface Zone { x: number; y: number; w: number; h: number; type: RoomType; name: string; finish?: FinishId }
interface Blocker { x: number; z: number; r: number; tallOnly: boolean }
type MatKey = Exclude<keyof Mats, 'floor' | 'floorTile'>
interface Item { u: number; v: number; su: number; sv: number; h: number; mat: MatKey; y0?: number; key?: boolean; shape?: 'box' | 'cyl' | 'sphere'; ceil?: boolean; grp?: string; wall?: boolean }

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
      zones.push({ ...big, type: r.type, name: r.name, finish: p.labels.find((l) => l.id === r.labelId)?.finish })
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
      zones.push({ x: x0 + i0 * cell, y: y0 + j0 * cell, w: (i1 - i0 + 1) * cell, h: (j1 - j0 + 1) * cell, type: l.type, name: l.name, finish: l.finish })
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
        ? { x: X(px), z: Z(py), r: o.style === 'opening' ? Math.min(o.w * s * 0.95 + 0.05, 0.75) : o.w * s * 0.95 + 0.05, tallOnly: false }
        : { x: X(px), z: Z(py), r: (o.w * s) / 2 + 0.35, tallOnly: true })
    }
  }
  return out
}

/** Furniture for one zone, in zone-local units: u along the long side, v across, from the centre. */
function layout(type: RoomType, name: string, LU: number, LV: number, f: Finish = finishOf('classic'), H = 2.8): Item[] {
  const e = 0.1
  const items: Item[] = []
  const modern = f.id !== 'classic'
  const put = (u: number, v: number, su: number, sv: number, h: number, mat: Item['mat'], y0 = 0) => items.push({ u, v, su, sv, h, mat, y0 })
  /** a pendant light hanging from the ceiling: cable, shade, glowing underside */
  const pendant = (u: number, v: number, drop: number) => {
    if (f.pendants === 'none' || f.pendants === 'linear') return
    const y = H - drop
    if (f.pendants === 'glass') {
      // a clear glass globe with a warm bulb inside
      items.push({ u, v, su: 0.008, sv: 0.008, h: drop - 0.1, mat: 'dark', y0: y + 0.1, ceil: true })
      items.push({ u, v, su: 0.24, sv: 0.24, h: 0.24, mat: 'glassLamp', y0: y - 0.14, shape: 'sphere', ceil: true })
      items.push({ u, v, su: 0.07, sv: 0.07, h: 0.07, mat: 'lamp', y0: y - 0.055, shape: 'sphere', ceil: true })
      return
    }
    const globe = f.pendants === 'globe'
    items.push({ u, v, su: 0.008, sv: 0.008, h: drop - 0.2, mat: 'dark', y0: y + 0.2, ceil: true })
    if (globe) items.push({ u, v, su: 0.26, sv: 0.26, h: 0.26, mat: 'lamp', y0: y - 0.05, shape: 'sphere', ceil: true })
    else {
      items.push({ u, v, su: f.pendants === 'brass' ? 0.34 : 0.16, sv: 0, h: 0.2, mat: 'shade', y0: y, shape: 'cyl', ceil: true })
      items.push({ u, v, su: f.pendants === 'brass' ? 0.3 : 0.13, sv: 0, h: 0.015, mat: 'lamp', y0: y - 0.005, shape: 'cyl', ceil: true })
    }
  }
  /** a black bar hung on two wires with five spotlights along it (over an island) */
  const spotBar = (u: number, v: number, L: number) => {
    const y = H - 0.95
    for (const k of [-0.42, 0.42]) items.push({ u: u + k * L, v, su: 0.006, sv: 0.006, h: 0.95, mat: 'dark', y0: y, ceil: true })
    items.push({ u, v, su: L, sv: 0.035, h: 0.035, mat: 'dark', y0: y, ceil: true })
    for (let k = 0; k < 5; k++) {
      const uu = u - L / 2 + 0.1 + ((L - 0.2) * k) / 4
      items.push({ u: uu, v, su: 0.11, sv: 0, h: 0.2, mat: 'dark', y0: y - 0.22, shape: 'cyl', ceil: true })
      items.push({ u: uu, v, su: 0.09, sv: 0, h: 0.012, mat: 'lamp', y0: y - 0.232, shape: 'cyl', ceil: true })
    }
  }
  /** a tall plant in a dark pot */
  const plant = (u: number, v: number, tall = 1.4) => {
    // all or nothing: a pot without its leaves looks wrong
    const grp = `plant${u.toFixed(2)}${v.toFixed(2)}`
    items.push({ u, v, su: 0.42, sv: 0, h: 0.5, mat: 'pot', shape: 'cyl', grp })
    items.push({ u, v, su: 0.75, sv: 0.75, h: 0.75, mat: 'plant', y0: tall - 0.65, shape: 'sphere', grp })
    items.push({ u, v, su: 0.04, sv: 0.04, h: tall - 0.6, mat: 'timber', y0: 0.5, grp })
  }
  const look = f.look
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
      if (look && !/terrace|balcon|deck|roof/i.test(name)) {
        const sw = Math.min(look.living === 'lounge' ? 3.0 : 2.6, LU - 1.4)
        const back = LV / 2 - e
        // the sofa along the far wall, with cushions
        put(0, back - 0.5, sw, 1.0, 0.42, 'fabric')
        put(0, back - 0.12, sw, 0.24, 0.8, 'fabric')
        for (const k of [-0.35, 0, 0.35]) put(k * sw, back - 0.3, 0.45, 0.14, 0.42, k === 0 && look.living === 'sectional' ? 'dark' : 'fabricWarm', 0.42)
        if (look.living === 'sectional' && LU > 4) {
          // the L: a chaise coming forward from one end
          put(-sw / 2 - 0.5, back - 1.0, 1.0, 2.0, 0.42, 'fabric')
          put(-sw / 2 - 0.88, back - 1.0, 0.24, 2.0, 0.8, 'fabric')
        }
        if (look.living !== 'lounge') put(0, 0.1, Math.min(3.2, LU - 0.8), Math.min(2.4, LV - 1.4), 0.01, 'rug')
        if (look.living === 'lounge') {
          // round rug, a black low table, two brown poufs
          items.push({ u: 0, v: 0.1, su: Math.min(3.2, LV - 0.8), sv: 0, h: 0.012, mat: 'rug', shape: 'cyl' })
          items.push({ u: -0.3, v: 0.2, su: 1.0, sv: 0, h: 0.34, mat: 'dark', shape: 'cyl' })
          items.push({ u: 0.55, v: -0.35, su: 0.62, sv: 0, h: 0.4, mat: 'fabricWarm', shape: 'cyl' })
          items.push({ u: -0.45, v: -0.6, su: 0.62, sv: 0, h: 0.4, mat: 'fabricWarm', shape: 'cyl' })
        } else {
          put(0, 0.15, 1.4, 0.75, 0.38, 'timber')
          // two armchairs: cream seats on dark frames (orange cushions in the gallery look)
          const ac = look.living === 'chairs' ? [[-0.55, -LV / 2 + e + 0.55], [0.55, -LV / 2 + e + 0.55]] : [[LU / 2 - e - 0.5, -0.5], [LU / 2 - e - 0.5, 0.5]]
          if (LU > 3.6) for (const [u, v] of ac) {
            put(u, v, 0.78, 0.78, 0.42, 'fabric')
            put(u, v, 0.86, 0.86, 0.06, 'dark', 0.36)
            put(u, v + (look.living === 'chairs' ? -0.32 : 0), look.living === 'chairs' ? 0.78 : 0.16, look.living === 'chairs' ? 0.14 : 0.78, 0.75, 'fabric')
            if (look.living === 'chairs') put(u, v - 0.18, 0.42, 0.12, 0.38, 'fabricWarm', 0.42)
          }
          if (look.fireplace) {
            // a long, low fire in the wall opposite the sofa
            put(0, -LV / 2 + e + 0.2, Math.min(2.2, LU - 1.2), 0.4, 0.55, 'dark')
            put(0, -LV / 2 + e + 0.42, Math.min(1.7, LU - 1.6), 0.04, 0.14, 'flame', 0.2)
          } else if (look.living !== 'chairs') put(0, -LV / 2 + e + 0.22, Math.min(1.9, LU - 1), 0.42, 0.5, 'dark')
        }
        if (LU > 3.5) plant(LU / 2 - e - 0.3, back - 0.3, look.living === 'lounge' ? 1.9 : 1.4)
        if (LU > 5) plant(-LU / 2 + e + 0.3, -LV / 2 + e + 0.3, 1.2)
        break
      }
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
        put(su, sv * 0.72, 0.44, 0.42, 0.45, look ? 'fabric' : 'fabricWarm')
        put(su, sv * 0.93, 0.44, 0.05, 0.9, look ? look.chairBack : 'fabricWarm')
      }
      if (modern) for (let i = 0; i < seats; i++) pendant(-tl / 2 + step * (i + 0.5), 0, 1.1)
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
        put(u, LV / 2 - e - 0.3, 0.6, 0.6, 0.88, 'cabinet')
        if (look) items[items.length - 1].wall = true
        put(u, LV / 2 - e - 0.3, 0.6, 0.62, 0.04, 'counter', 0.88)
        put(u, LV / 2 - e - 0.17, 0.6, 0.35, look?.kitchen === 'tall' ? H - 1.55 : 0.7, 'cabinet', 1.5)
        if (look) {
          // stone splashback, and a line of light under the wall units
          put(u, LV / 2 - e - 0.01, 0.6, 0.02, 0.58, 'counter', 0.92)
          put(u, LV / 2 - e - 0.3, 0.6, 0.02, 0.012, 'cove', 1.48)
        }
        if (i === 1) put(u, LV / 2 - e - 0.3, 0.5, 0.45, 0.02, 'steel', 0.92)
      }
      if (look?.kitchen === 'tall') {
        // a floor-to-ceiling column with two steel ovens in it
        const cu = -LU / 2 + e + 0.36, cv = LV / 2 - e - 0.36
        put(cu, cv, 0.7, 0.7, H - 0.05, 'cabinet')
        put(cu, cv - 0.36, 0.6, 0.02, 0.58, 'steel', 0.85)
        put(cu, cv - 0.36, 0.6, 0.02, 0.42, 'steel', 1.48)
      } else put(-LU / 2 + e + 0.36, LV / 2 - e - 0.36, 0.7, 0.7, 1.85, 'steel')
      if (LV > 3 && LU > 2.8) {
        const iw = Math.min(modern ? 2.4 : 1.6, LU - 1.6)
        if (!modern) put(0.2, -0.3, iw, 0.8, 0.9, 'island')
        else {
          // a stone island with an overhang, three stools, pendants above
          // one set: if the island can't go in, its stools and lights don't either
          const from = items.length
          const bar = look?.island === 'bar' && LU - 1.6 >= 1.6 + 1.9
          const w2 = bar ? 1.6 : iw
          const iu = bar ? -LU / 2 + e + 0.8 + w2 / 2 : 0.2
          // a stone block with a thick slab top
          put(iu, -0.2, w2, 0.8, 0.8, 'island')
          put(iu, -0.25, w2 + 0.04, 0.95, 0.12, 'islandTop', 0.8)
          if (bar) {
            // a walnut table runs on from the island, chairs along it
            const tl = Math.min(2.4, LU / 2 - e - (iu + w2 / 2) - 0.3)
            const tu = iu + w2 / 2 + tl / 2
            put(tu, -0.3, tl, 0.9, 0.05, 'timber', 0.72)
            put(iu + w2 / 2 + tl - 0.1, -0.3, 0.1, 0.7, 0.72, 'dark')
            const n = Math.max(2, Math.min(3, Math.floor(tl / 0.62)))
            for (let k = 0; k < n; k++) {
              const u = tu - tl / 2 + (tl / n) * (k + 0.5)
              put(u, -1.0, 0.5, 0.48, 0.46, 'fabric')
              put(u, -1.22, 0.5, 0.08, 0.86, 'fabricWarm')
            }
            spotBar(iu + w2 / 2, -0.25, Math.min(2.2, w2 + tl - 0.4))
          } else {
            const n = Math.max(2, Math.min(4, Math.floor(iw / 0.6)))
            for (let k = 0; k < n; k++) {
              const u = iu - iw / 2 + (iw / n) * (k + 0.5)
              items.push({ u, v: -1.05, su: 0.38, sv: 0, h: 0.66, mat: 'stool', shape: 'cyl' })
              put(u, -1.25, 0.36, 0.04, 0.3, 'stool', 0.66)
            }
            for (let k = 0; k < 3; k++) pendant(iu - iw / 3 + (iw / 3) * k, -0.25, 1.15)
          }
          for (let k = from; k < items.length; k++) items[k].grp = 'island'
        }
      }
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
      // shelving (modern finishes: tall units in the kitchen's colour, a walk-in wardrobe)
      const sh = modern ? 'cabinet' : 'timber'
      put(0, -LV / 2 + e + 0.2, Math.min(LU - 2 * e, 2.4), 0.4, 1.9, sh)
      if (LV > 1.6) put(0, LV / 2 - e - 0.2, Math.min(LU - 2 * e, 2.4), 0.4, 1.9, sh)
      break
    }
  }
  // the main piece (bed, sofa, table, desk, car) anchors the set: without it, nothing goes in
  if (items.length && ['bedroom', 'living', 'dining', 'office', 'garage'].includes(type)) items[0].key = true
  if (type === 'dining') { const t = items.find((i) => i.h === 0.05); if (t) { items[0].key = false; t.key = true } }
  return items
}

/** Lay out a zone, trying the four mirrorings; keep the one that blocks the fewest doors and windows. */
function furnish(group: THREE.Group, z: Zone, X: (v: number) => number, Z: (v: number) => number, s: number, m: Mats, blockers: Blocker[], elevation = 0, f: Finish = finishOf('classic'), H = 2.8, walls: { ax: number; az: number; bx: number; bz: number }[] = []): THREE.Group | null {
  const W = z.w * s, D = z.h * s
  const cx = X(z.x + z.w / 2), cz = Z(z.y + z.h / 2)
  const alongX = W >= D
  const LU = alongX ? W : D, LV = alongX ? D : W
  const items = layout(z.type, z.name, LU, LV, f, H)
  if (!items.length) return null
  type V = { fu: number; fv: number; du: number; dv: number }
  const world = (it: Item, t: V) => {
    const u = it.u * t.fu + t.du, v = it.v * t.fv + t.dv
    return alongX ? { x: cx + u, z: cz + v, sx: it.su, sz: it.sv } : { x: cx + v, z: cz + u, sx: it.sv, sz: it.su }
  }
  const fits = (t: V) => items.every((it) => Math.abs(it.u * t.fu + t.du) + it.su / 2 <= LU / 2 + 1e-6 && Math.abs(it.v * t.fv + t.dv) + it.sv / 2 <= LV / 2 + 1e-6)
  const hits = (it: Item, t: V) => {
    if (it.h < 0.05 || it.ceil) return false // rugs can lie anywhere; lights hang above it all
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
    // units that belong against a wall (a kitchen run) cost more standing in open space
    for (const it of items) if (it.wall && !backedByWall(it, t)) cost += 0.6
    if (!best || cost < best.cost - 1e-6) best = { t, cost }
  }
  if (!best || best.cost >= 100) return null // the main piece can't go anywhere: leave the room empty
  function backedByWall(it: Item, t: V) {
    const u = it.u * t.fu + t.du, v = (it.v + it.sv / 2 + 0.15) * t.fv + t.dv
    const px = alongX ? cx + u : cx + v, pz = alongX ? cz + v : cz + u
    return walls.some((w) => {
      const L2 = (w.bx - w.ax) ** 2 + (w.bz - w.az) ** 2
      if (L2 < 1e-6) return false
      const k = Math.max(0, Math.min(1, ((px - w.ax) * (w.bx - w.ax) + (pz - w.az) * (w.bz - w.az)) / L2))
      return Math.hypot(px - (w.ax + k * (w.bx - w.ax)), pz - (w.az + k * (w.bz - w.az))) < 0.3
    })
  }
  // one group per room, so it can step aside when real furniture is placed there
  const zone = new THREE.Group()
  zone.name = `furniture ${z.name}`
  const xa = X(z.x), xb = X(z.x + z.w), za = Z(z.y), zb = Z(z.y + z.h)
  zone.userData.furnZone = { x0: Math.min(xa, xb), z0: Math.min(za, zb), x1: Math.max(xa, xb), z1: Math.max(za, zb), y: elevation }
  group.add(zone)
  const dropped = new Set(items.filter((it) => it.grp && hits(it, best!.t)).map((it) => it.grp!))
  for (const it of items) {
    if (hits(it, best.t) || (it.grp && dropped.has(it.grp))) continue
    const w = world(it, best.t)
    const y = (it.y0 ?? 0) + it.h / 2 + 0.03
    let g: THREE.BufferGeometry
    if (it.shape === 'cyl') g = new THREE.CylinderGeometry(it.su / 2, it.su / 2, it.h, 20).translate(w.x, y, w.z)
    else if (it.shape === 'sphere') g = new THREE.SphereGeometry(it.su / 2, 20, 14).translate(w.x, y, w.z)
    else g = box(w.sx, it.h, w.sz, w.x, y, w.z, 0)
    const mesh = new THREE.Mesh(g, m[it.mat] as THREE.Material)
    mesh.castShadow = it.mat !== 'glass' && it.mat !== 'rug' && it.mat !== 'lamp' && !it.ceil
    mesh.receiveShadow = true
    if (it.ceil) mesh.userData.ceiling = true
    zone.add(mesh)
  }
  return zone
}

/**
 * Lights on the ceiling of a room, by finish: warm cove strips along the walls, a black track of
 * spotlights, a ring light. Kept apart from the furniture so they stay put whatever is moved.
 */
function fittings(z: Zone, X: (v: number) => number, Z: (v: number) => number, s: number, m: Mats, f: Finish, H: number): THREE.Group | null {
  const x0 = X(z.x), x1 = X(z.x + z.w), z0 = Z(z.y), z1 = Z(z.y + z.h)
  const W = Math.abs(x1 - x0), D = Math.abs(z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  if (W < 1.5 || D < 1.5) return null
  const g = new THREE.Group()
  g.name = `lights ${z.name}`
  const lit = ['living', 'dining', 'bedroom', 'kitchen', 'corridor', 'office'].includes(z.type) && !/terrace|balcon|deck|roof/i.test(z.name)
  if (!lit) return null
  if (f.cove) {
    // a warm line of light just under the ceiling, round the room
    const y = H - 0.12, k = 0.035
    for (const [w, d, x, zz] of [[W - 0.06, k, cx, z0 + 0.03], [W - 0.06, k, cx, z1 - 0.03], [k, D - 0.06, x0 + 0.03, cz], [k, D - 0.06, x1 - 0.03, cz]] as const)
      g.add(new THREE.Mesh(box(w, 0.025, d, x, y, zz, 0), m.cove))
  }
  if (f.track && ['living', 'kitchen', 'dining'].includes(z.type)) {
    // a black ceiling track along the room's long side, with cylinder spots angled down
    const along = W >= D, L = (along ? W : D) * 0.7
    const tr = new THREE.Mesh(along ? box(L, 0.03, 0.03, cx, H - 0.05, cz, 0) : box(0.03, 0.03, L, cx, H - 0.05, cz, 0), m.dark)
    g.add(tr)
    const n = Math.max(3, Math.min(6, Math.round(L / 0.8)))
    for (let i = 0; i < n; i++) {
      const t = -L / 2 + (L / (n - 1)) * i
      const px = along ? cx + t : cx, pz = along ? cz : cz + t
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 16).translate(px, H - 0.16, pz), m.dark)
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.01, 16).translate(px, H - 0.245, pz), m.lamp)
      g.add(can, tip)
    }
  }
  if (f.downlights) {
    // recessed downlights about every 1.4 m
    const nx = Math.max(1, Math.round((W - 0.8) / 1.4)), nz = Math.max(1, Math.round((D - 0.8) / 1.4))
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const px = cx - W / 2 + 0.4 + ((W - 0.8) * (i + 0.5)) / nx, pz = cz - D / 2 + 0.4 + ((D - 0.8) * (j + 0.5)) / nz
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 14).translate(px, H - 0.01, pz), m.lamp))
    }
  }
  if (f.ring && z.type === 'living') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(0.7, Math.min(W, D) / 4), 0.022, 10, 64), m.lamp)
    ring.rotation.x = Math.PI / 2
    ring.position.set(cx, H - 0.75, cz)
    g.add(ring)
    for (const a of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) {
      const r = Math.min(0.7, Math.min(W, D) / 4)
      g.add(new THREE.Mesh(box(0.005, 0.72, 0.005, cx + Math.cos(a) * r, H - 0.37, cz + Math.sin(a) * r, 0), m.dark))
    }
  }
  if (!g.children.length) return null
  g.traverse((o) => { o.userData.ceiling = true; (o as THREE.Mesh).castShadow = false })
  return g
}

/** a room rectangle less any voids in it, as rectangles */
function minusVoids(q: { x: number; y: number; w: number; h: number }, voids: Void[]) {
  let parts = [q]
  for (const v of voids) {
    const next: typeof parts = []
    for (const r of parts) {
      const ix0 = Math.max(r.x, v.x), iy0 = Math.max(r.y, v.y), ix1 = Math.min(r.x + r.w, v.x + v.w), iy1 = Math.min(r.y + r.h, v.y + v.h)
      if (ix1 <= ix0 || iy1 <= iy0) { next.push(r); continue }
      if (iy0 > r.y) next.push({ x: r.x, y: r.y, w: r.w, h: iy0 - r.y })
      if (iy1 < r.y + r.h) next.push({ x: r.x, y: iy1, w: r.w, h: r.y + r.h - iy1 })
      if (ix0 > r.x) next.push({ x: r.x, y: iy0, w: ix0 - r.x, h: iy1 - iy0 })
      if (ix1 < r.x + r.w) next.push({ x: ix1, y: iy0, w: r.x + r.w - ix1, h: iy1 - iy0 })
    }
    parts = next
  }
  return parts.filter((r) => r.w > 0.01 && r.h > 0.01)
}

const overlaps = (v: Void, z: Zone) => v.x < z.x + z.w && v.x + v.w > z.x && v.y < z.y + z.h && v.y + v.h > z.y

/** true when a wall runs along the segment a–b (so it needs no railing) */
function alongWall(a: { x: number; y: number }, b: { x: number; y: number }, walls: Wall[]) {
  const near = (q: { x: number; y: number }) => walls.some((w) => {
    const L2 = (w.b.x - w.a.x) ** 2 + (w.b.y - w.a.y) ** 2
    if (L2 < 1e-6) return false
    const t = Math.max(0, Math.min(1, ((q.x - w.a.x) * (w.b.x - w.a.x) + (q.y - w.a.y) * (w.b.y - w.a.y)) / L2))
    return Math.hypot(q.x - (w.a.x + t * (w.b.x - w.a.x)), q.y - (w.a.y + t * (w.b.y - w.a.y))) < w.t / 2 + 0.15
  })
  return [0.25, 0.5, 0.75].every((k) => near({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }))
}

/** a straight railing from a to b at floor height y: steel bars or glass, 1.0 m high */
function railing(a: { x: number; z: number; y: number }, b: { x: number; z: number; y: number }, kind: Railing, out: THREE.BufferGeometry[], glass: THREE.BufferGeometry[]) {
  const L = Math.hypot(b.x - a.x, b.z - a.z)
  if (L < 0.05) return
  const th = Math.atan2(b.z - a.z, b.x - a.x)
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, y = a.y
  out.push(box(L, 0.04, 0.05, mx, y + 1.0, mz, -th))
  if (kind === 'glass') {
    glass.push(box(L - 0.04, 0.9, 0.015, mx, y + 0.52, mz, -th))
    out.push(box(L, 0.05, 0.05, mx, y + 0.03, mz, -th))
    return
  }
  out.push(box(L, 0.03, 0.03, mx, y + 0.1, mz, -th))
  const n = Math.max(1, Math.round(L / 0.12))
  for (let i = 0; i <= n; i++) {
    const t = i / n
    out.push(box(0.018, 0.9, 0.018, a.x + (b.x - a.x) * t, y + 0.55, a.z + (b.z - a.z) * t, -th))
  }
}

/** a sloping stair rail along one side of a flight: edges are that side of each tread, bottom first */
function stairRail(edges: { a: THREE.Vector3; b: THREE.Vector3 }[], kind: Railing, out: THREE.BufferGeometry[], glass: THREE.BufferGeometry[]) {
  if (!edges.length) return
  const mid = (e: { a: THREE.Vector3; b: THREE.Vector3 }) => e.a.clone().add(e.b).multiplyScalar(0.5)
  const first = mid(edges[0]), last = mid(edges[edges.length - 1])
  for (const e of edges) {
    const m = mid(e)
    if (kind === 'glass') {
      const L = e.a.distanceTo(e.b)
      glass.push(box(L, 0.9, 0.015, m.x, m.y + 0.5, m.z, -Math.atan2(e.b.z - e.a.z, e.b.x - e.a.x)))
    } else out.push(box(0.02, 0.92, 0.02, m.x, m.y + 0.46, m.z, 0))
  }
  // the handrail: one straight piece from the first baluster to the last
  if (edges.length < 2) return
  const a = first.clone().setY(first.y + 0.92), b = last.clone().setY(last.y + 0.92)
  const L = a.distanceTo(b)
  const g = new THREE.BoxGeometry(L, 0.04, 0.05)
  const dir = b.clone().sub(a).normalize()
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir))
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
  out.push(g)
}

/** a thin wall-like solid along a railing, so the walker can't step through it */
function segSolid(ax: number, az: number, bx: number, bz: number): Solid {
  const L = Math.hypot(bx - ax, bz - az) || 1
  const c = (bx - ax) / L, sn = (bz - az) / L
  return { cx: (ax + bx) / 2, cz: (az + bz) / 2, hl: L / 2, ht: 0.03, c, s: sn }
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


// ---------------------------------------------------------------------------
// House colours and finishing materials

/** a box geometry less one face (by its group), and that face on its own; -1 keeps the box whole */
function splitFace(g: THREE.BufferGeometry, group: number): [THREE.BufferGeometry, THREE.BufferGeometry | null] {
  const n = g.toNonIndexed()
  g.dispose()
  const gr = n.groups.find((x) => x.materialIndex === group)
  n.clearGroups()
  if (!gr) return [n, null]
  const slice = (keep: (i: number) => boolean) => {
    const out = new THREE.BufferGeometry()
    for (const name of ['position', 'normal', 'uv']) {
      const a = n.getAttribute(name) as THREE.BufferAttribute
      const vals: number[] = []
      for (let i = 0; i < a.count; i++) if (keep(i)) for (let k = 0; k < a.itemSize; k++) vals.push(a.array[i * a.itemSize + k])
      out.setAttribute(name, new THREE.Float32BufferAttribute(vals, a.itemSize))
    }
    return out
  }
  const inFace = (i: number) => i >= gr.start && i < gr.start + gr.count
  const rest = slice((i) => !inFace(i)), face = slice(inFace)
  n.dispose()
  return [rest, face]
}

/** texture coordinates on an outside wall face: along the wall and up it, in tiles */
function facadeUV(g: THREE.BufferGeometry, c: number, sn: number, tile: number) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const uv = g.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) * c + pos.getZ(i) * sn) / tile, pos.getY(i) / tile)
  uv.needsUpdate = true
}

/** light grey textures for each facade: the chosen colour tints them */
function facadeTex(f: Facade, seed = 21) {
  const r = rng(seed)
  return canvasTex((g, n) => {
    const fill = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h) }
    const grey = (lo: number, hi: number) => { const v = Math.round(lo + r() * (hi - lo)); return `rgb(${v},${v},${v})` }
    switch (f) {
      case 'paint': fill('#fff', 0, 0, n, n); for (let i = 0; i < 400; i++) fill(`rgba(0,0,0,${0.015 + r() * 0.02})`, r() * n, r() * n, 2, 2); break
      case 'textured':
        fill('#f4f4f4', 0, 0, n, n)
        for (let i = 0; i < 5000; i++) { fill(`rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.05 + r() * 0.08})`, r() * n, r() * n, 1 + r() * 3, 1 + r() * 3) }
        break
      case 'stone': {
        // random courses of stones with dark joints
        fill('#5a5a5a', 0, 0, n, n)
        let y = 0
        while (y < n) {
          const h = n / 8 + r() * (n / 10)
          let x = -r() * n * 0.2
          while (x < n) {
            const w = n / 6 + r() * (n / 4)
            const c = grey(185, 245)
            for (const ox of [-n, 0, n]) for (const oy of [0, y + h > n ? -n : 0]) fill(c, x + ox + 2, y + oy + 2, w - 4, Math.min(h, n - y) - 4 + (oy ? 0 : 0))
            x += w
          }
          y += h
        }
        for (let i = 0; i < 2500; i++) fill(`rgba(0,0,0,${r() * 0.06})`, r() * n, r() * n, 2, 2)
        break
      }
      case 'timber': {
        // vertical boards
        const k = 8, bw = n / k
        for (let i = 0; i < k; i++) {
          fill(grey(170, 235), i * bw, 0, bw, n)
          for (let j = 0; j < 30; j++) fill(`rgba(0,0,0,${0.04 + r() * 0.05})`, i * bw + r() * bw, 0, 1, n)
          fill('rgba(0,0,0,0.55)', i * bw, 0, 2, n)
        }
        break
      }
      case 'brick': {
        // running bond, 15 courses
        fill('#c9c9c9', 0, 0, n, n)
        const rows = 14, bh = n / rows, bw = n / 4
        for (let j = 0; j < rows; j++) for (let i = -1; i < 5; i++) fill(grey(150, 215), i * bw + (j % 2 ? bw / 2 : 0) + 2, j * bh + 2, bw - 4, bh - 4)
        break
      }
      case 'concrete': {
        fill('#d8d8d6', 0, 0, n, n)
        for (let i = 0; i < 3000; i++) fill(`rgba(0,0,0,${r() * 0.05})`, r() * n, r() * n, 2, 2)
        // board marks and panel joints with tie holes
        for (let j = 0; j < 8; j++) fill('rgba(0,0,0,0.05)', 0, (j * n) / 8, n, 1)
        fill('rgba(0,0,0,0.25)', 0, 0, n, 2); fill('rgba(0,0,0,0.25)', 0, 0, 2, n)
        for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(x * n, y * n, 3, 0, 7); g.fill() }
        break
      }
      case 'coral': {
        fill('#f3f1ec', 0, 0, n, n)
        for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.1})`; g.beginPath(); g.arc(r() * n, r() * n, 1 + r() * 3.5, 0, 7); g.fill() }
        for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(120,100,70,${r() * 0.06})`; g.beginPath(); g.arc(r() * n, r() * n, 10 + r() * 30, 0, 7); g.fill() }
        break
      }
    }
  }, 512)
}

/** light grey roof textures; u runs across the slope (0.76 m a repeat), v up it (1 m of height a repeat) */
function roofTex(k: RoofMat) {
  const r = rng(9)
  return canvasTex((g, n) => {
    const fill = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h) }
    switch (k) {
      case 'mabati': {
        const grd = g.createLinearGradient(0, 0, n, 0)
        for (let i = 0; i <= 8; i++) grd.addColorStop(i / 8, i % 2 ? '#b8b8b8' : '#ffffff')
        g.fillStyle = grd; g.fillRect(0, 0, n, n)
        break
      }
      case 'seam': fill('#e8e8e8', 0, 0, n, n); for (const x of [0, 0.5]) { fill('#9a9a9a', x * n, 0, 3, n); fill('#ffffff', x * n + 3, 0, 2, n) } break
      case 'clay': case 'ctile': case 'stonecoat': {
        // rows of tiles, each row shaded towards its lower edge; clay tiles also rounded across
        const rows = 7, cols = k === 'clay' ? 3 : 2, rh = n / rows, cw = n / cols
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const x = i * cw + (j % 2 && k !== 'clay' ? cw / 2 : 0)
          for (const ox of [0, -n]) {
            const grd = k === 'clay' ? g.createLinearGradient(x + ox, 0, x + ox + cw, 0) : g.createLinearGradient(0, j * rh, 0, (j + 1) * rh)
            const base = 200 + Math.round(r() * 40)
            grd.addColorStop(0, `rgb(${base - 70},${base - 70},${base - 70})`)
            grd.addColorStop(0.5, `rgb(${base},${base},${base})`)
            grd.addColorStop(1, `rgb(${base - 60},${base - 60},${base - 60})`)
            g.fillStyle = grd
            g.fillRect(x + ox, j * rh, cw, rh)
          }
        }
        for (let j = 0; j < rows; j++) fill('rgba(0,0,0,0.45)', 0, (j + 1) * rh - 3, n, 3)
        if (k === 'stonecoat') for (let i = 0; i < 6000; i++) fill(`rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},0.12)`, r() * n, r() * n, 1.5, 1.5)
        break
      }
    }
  })
}

interface PalMats {
  outer: THREE.Material
  accent: THREE.Material | null
  tile: number
  accentTile: number
  inner: THREE.Material
  gable: THREE.Material
  roof: THREE.Material
  frame: THREE.Material
  door: THREE.Material
  dispose(): void
}

function makePalMats(p: Palette, finishWall: string): PalMats {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o })
  const fd = facadeOf(p.facade), ad = p.accent !== 'none' ? facadeOf(p.accent) : null
  const outerTex = facadeTex(p.facade)
  const accentTex = ad ? facadeTex(ad.id, 33) : null
  const rTex = roofTex(p.roofMat)
  const metal = p.roofMat === 'mabati' || p.roofMat === 'seam'
  const out: PalMats = {
    outer: std({ map: outerTex, color: p.walls, roughness: fd.rough }),
    accent: ad ? std({ map: accentTex!, color: p.accentColour, roughness: ad.rough }) : null,
    tile: fd.tile,
    accentTile: ad?.tile ?? fd.tile,
    inner: std({ color: p.interior ?? finishWall, roughness: 0.92 }),
    gable: std({ map: outerTex, color: p.walls, roughness: fd.rough, side: THREE.DoubleSide }),
    roof: std({ map: rTex, color: p.roof, roughness: metal ? 0.5 : 0.8, metalness: metal ? 0.35 : 0, side: THREE.DoubleSide }),
    frame: std({ color: p.frames, roughness: 0.5, metalness: 0.2 }),
    door: std({ color: p.door, roughness: 0.4, metalness: 0.15 }),
    dispose() {
      for (const m of [out.outer, out.accent, out.inner, out.gable, out.roof, out.frame, out.door]) m?.dispose()
      for (const t of [outerTex, accentTex, rTex]) t?.dispose()
    },
  }
  return out
}
