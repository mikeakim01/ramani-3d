/**
 * Library thumbnails, rendered from the real assets in a small offscreen renderer, one at a
 * time between frames, and cached for the session. Ground and grass use their atlas tile.
 */
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ASSETS, assetById, GROUNDS, NEIGHBOUR_DEFAULTS } from './catalog'
import { loadFile } from './files'
import { makeHouse, makeObject } from './builders'
import { defaultLook, makePerson } from './people'
import { groundAtlas } from './terrain'
import { NEIGHBOUR_SIZE } from './model'

const cache = new Map<string, string>()
const waiting = new Map<string, ((url: string) => void)[]>()
const queue: string[] = []
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let busy = false
const W = 168, H = 128

function setup() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setSize(W, H, false)
  renderer.setPixelRatio(1)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace
  scene = new THREE.Scene()
  const pm = new THREE.PMREMGenerator(renderer)
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.6
  pm.dispose()
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4)
  sun.position.set(3, 6, 4)
  scene.add(sun, new THREE.HemisphereLight('#ffffff', '#444444', 0.9))
}

function render(id: string): string {
  if (id.startsWith('ground:')) return tile(id.slice(7))
  if (!renderer) setup()
  let obj: THREE.Object3D
  let mixer: THREE.AnimationMixer | null = null
  if (id.startsWith('person.')) {
    const p = makePerson(id, defaultLook(id, 3), id === 'person.boy' ? 'wave' : 'idle', 1)
    p.mixer.update(0.6)
    mixer = p.mixer
    obj = p.root
  } else if (id.startsWith('house.')) {
    const st = id.slice(6)
    const s = NEIGHBOUR_SIZE[st]
    const d = NEIGHBOUR_DEFAULTS[st]
    obj = makeHouse(st, s.w, s.d, s.storeys, d.roof, d.colour, d.roofColour)
  } else obj = makeObject(id, null)
  if ((obj as THREE.LOD).isLOD) (obj as THREE.LOD).autoUpdate = false
  scene!.add(obj)
  obj.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(obj, true)
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3())
  const r = Math.max(size.x, size.y * 1.15, size.z) * 0.62 + 0.05
  const cam = new THREE.PerspectiveCamera(32, W / H, 0.05, 500)
  const dist = r / Math.tan((16 * Math.PI) / 180)
  cam.position.set(c.x + dist * 0.62, c.y + dist * 0.38, c.z + dist * 0.72)
  cam.lookAt(c)
  renderer!.render(scene!, cam)
  const url = renderer!.domElement.toDataURL('image/png')
  scene!.remove(obj)
  mixer?.stopAllAction()
  return url
}

/** a ground swatch from the terrain atlas */
function tile(groundId: string): string {
  const i = GROUNDS.findIndex((g) => g.id === groundId)
  const src = groundAtlas().image as HTMLCanvasElement
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const T = 256
  c.getContext('2d')!.drawImage(src, (i % 4) * T, Math.floor(i / 4) * T, T, (T * H) / W, 0, 0, W, H)
  return c.toDataURL('image/png')
}

function pump() {
  if (busy || !queue.length) return
  busy = true
  const id = queue.shift()!
  // one thumbnail per idle slot keeps the studio responsive
  // assets from model files wait for their file first (a failed file draws its outline box)
  const file = assetById(id)?.file
  const ready = file ? loadFile(file) : Promise.resolve()
  void ready.then(() => setTimeout(() => {
    let url = ''
    try { url = render(id) } catch (e) { console.warn('thumbnail failed', id, e) }
    cache.set(id, url)
    for (const f of waiting.get(id) ?? []) f(url)
    waiting.delete(id)
    busy = false
    pump()
  }, 0))
}

/** the thumbnail for an asset (or 'ground:<id>'), rendered on demand */
export function thumb(id: string, done: (url: string) => void): string | null {
  const have = cache.get(id)
  if (have !== undefined) return have
  if (!waiting.has(id)) { waiting.set(id, []); queue.push(id) }
  waiting.get(id)!.push(done)
  pump()
  return null
}

/** every asset that can be shown in the library has a thumbnail source */
export const thumbIds = () => [...ASSETS.map((a) => a.id), ...GROUNDS.map((g) => `ground:${g.id}`)]

export function disposeThumbs() {
  renderer?.dispose()
  renderer = null
  scene = null
}
