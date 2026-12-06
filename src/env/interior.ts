/**
 * Interior furniture for the Environment Studio, generated in code (original work, MIT like
 * the app): living, dining, bedroom, kitchen, bathroom, office, laundry and garage pieces.
 *
 * Every piece is built in metres, centred, standing on y = 0, with its front (where you sit,
 * open, or walk up to) facing +Z. Parts are merged per material, so a sofa is three or four
 * draw calls however many cushions it has. The chosen finish (`material`) colours the main
 * surface; legs, ceramics, glass and so on keep their own look.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { lampGlass, mat, swatch, type Part } from './builders'

// ------------------------------------------------------------------ shared finishes

const F = {
  leg: () => mat('int-leg', '#2a2826', 0.5, { metal: 0.6 }),
  oak: () => mat('int-oak', '#b08454', 0.6),
  walnut: () => mat('int-walnut', '#5e3f2a', 0.55),
  white: () => mat('int-white', '#f1efea', 0.5),
  ceramic: () => mat('int-ceramic', '#fbfbf8', 0.18),
  steel: () => mat('int-steel', '#c4c8cc', 0.3, { metal: 0.8 }),
  chrome: () => mat('int-chrome', '#e6e9ec', 0.12, { metal: 1 }),
  black: () => mat('int-black', '#1b1c1e', 0.35, { metal: 0.2 }),
  screen: () => mat('int-screen', '#0d1014', 0.08, { metal: 0.4 }),
  glass: () => mat('int-glass', '#cfe3ea', 0.05, { metal: 0.1, transparent: true, opacity: 0.28 }),
  mirror: () => mat('int-mirror', '#dfe8ec', 0.03, { metal: 1 }),
  linen: () => mat('int-linen', '#f4f2ec', 0.95),
  pillow: () => mat('int-pillow', '#e9e4da', 0.95),
  mattress: () => mat('int-mattress', '#ecebe6', 0.9),
  rubber: () => mat('int-rubber', '#1c1c1c', 0.85),
  water: () => mat('int-water', '#9fd0e0', 0.05, { transparent: true, opacity: 0.6 }),
  books: [() => mat('int-book1', '#8c2f2f', 0.8), () => mat('int-book2', '#2f4f7a', 0.8), () => mat('int-book3', '#c9a24a', 0.8), () => mat('int-book4', '#3d6b4a', 0.8)],
  rugEdge: () => mat('int-rug-edge', '#e8e2d4', 0.95),
  pegboard: () => mat('int-peg', '#c8a876', 0.8),
}

// ------------------------------------------------------------------ geometry helpers

type G = THREE.BufferGeometry
const clean = (g: G) => {
  const n = g.index ? g.toNonIndexed() : g
  if (n.attributes.uv) n.deleteAttribute('uv')
  return n
}
/** box w × h × d with its bottom-centre at (x, y, z) */
const bx = (w: number, h: number, d: number, x = 0, y = 0, z = 0): G => clean(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z))
/** rounded box (cushions, mattresses, appliances) */
const rb = (w: number, h: number, d: number, r: number, x = 0, y = 0, z = 0): G =>
  clean(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999).translate(x, y + h / 2, z))
/** upright cylinder, bottom at y */
const cy = (r0: number, r1: number, h: number, x = 0, y = 0, z = 0, seg = 14): G => clean(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z))
/** cylinder lying along X (rails, tubes), centred at (x, y, z) */
const tubeX = (r: number, len: number, x = 0, y = 0, z = 0): G => clean(new THREE.CylinderGeometry(r, r, len, 10).rotateZ(Math.PI / 2).translate(x, y, z))
const tubeZ = (r: number, len: number, x = 0, y = 0, z = 0): G => clean(new THREE.CylinderGeometry(r, r, len, 10).rotateX(Math.PI / 2).translate(x, y, z))
const rotY = (g: G, a: number) => g.rotateY(a)
/** a wheel: a short cylinder on its side, centred at (x, y, z), axle along X */
const wheelX = (r: number, t: number, x: number, y: number, z: number): G => clean(new THREE.CylinderGeometry(r, r, t, 20).rotateZ(Math.PI / 2).translate(x, y, z))

/** collect geometries per material, then merge each group into one part */
class Kit {
  private groups = new Map<THREE.Material, { gs: G[]; shadow: boolean }>()
  add(m: THREE.Material, ...gs: G[]) { return this.put(m, true, gs) }
  /** parts that should not cast shadows (glass, rugs, screens) */
  flat(m: THREE.Material, ...gs: G[]) { return this.put(m, false, gs) }
  private put(m: THREE.Material, shadow: boolean, gs: G[]) {
    const e = this.groups.get(m) ?? { gs: [], shadow }
    e.gs.push(...gs)
    this.groups.set(m, e)
    return this
  }
  parts(): Part[] {
    return [...this.groups].map(([m, e]) => {
      const geo = mergeGeometries(e.gs)!
      geo.computeBoundingSphere()
      return { geo, mat: m, shadow: e.shadow }
    })
  }
}

/** four legs at the corners of a w × d footprint, inset by i */
const legs4 = (w: number, d: number, h: number, i = 0.05, r = 0.02, round = true, z0 = 0) =>
  [-1, 1].flatMap((sx) => [-1, 1].map((sz) => (round ? cy(r, r, h, sx * (w / 2 - i), 0, z0 + sz * (d / 2 - i), 8) : bx(r * 2, h, r * 2, sx * (w / 2 - i), 0, z0 + sz * (d / 2 - i)))))

// ------------------------------------------------------------------ living

function sofa(main: THREE.Material, seats: number, w: number): Part[] {
  const k = new Kit(), d = 0.92, seatH = 0.42, arm = 0.18
  const inner = w - 2 * arm, cw = inner / seats
  k.add(main,
    rb(w, 0.24, d, 0.04, 0, 0.1, 0), // base
    rb(w, 0.5, 0.2, 0.05, 0, 0.3, -d / 2 + 0.1), // back frame
    rb(arm, 0.34, d, 0.05, -w / 2 + arm / 2, 0.3, 0), rb(arm, 0.34, d, 0.05, w / 2 - arm / 2, 0.3, 0), // arms
  )
  for (let i = 0; i < seats; i++) {
    const x = -inner / 2 + cw * (i + 0.5)
    k.add(main, rb(cw - 0.02, 0.1, d - 0.26, 0.04, x, 0.34, 0.06)) // seat cushion
    k.add(main, rb(cw - 0.04, 0.4, 0.16, 0.06, x, seatH - 0.02, -d / 2 + 0.26).rotateX(-0.12)) // back cushion
  }
  k.add(F.leg(), ...legs4(w, d, 0.1, 0.07, 0.02, false))
  return k.parts()
}

function cornerSofa(main: THREE.Material): Part[] {
  // a three-seater with a chaise on its right, reaching forward
  const k = new Kit()
  const base = sofa(main, 3, 2.5)
  for (const p of base) k.add(p.mat, p.geo.clone().translate(0, 0, -0.45))
  k.add(main, rb(0.9, 0.24, 1.0, 0.04, 0.8, 0.1, 0.5), rb(0.86, 0.1, 0.96, 0.04, 0.8, 0.34, 0.5), rb(0.18, 0.34, 1.0, 0.05, 1.16, 0.3, 0.5))
  k.add(F.leg(), bx(0.04, 0.1, 0.04, 0.4, 0, 0.94), bx(0.04, 0.1, 0.04, 1.2, 0, 0.94))
  return k.parts()
}

function armchair(main: THREE.Material): Part[] {
  const k = new Kit(), w = 0.86, d = 0.86
  k.add(main, rb(w, 0.24, d, 0.04, 0, 0.12, 0), rb(w, 0.55, 0.2, 0.06, 0, 0.3, -d / 2 + 0.1),
    rb(0.16, 0.32, d, 0.05, -w / 2 + 0.08, 0.32, 0), rb(0.16, 0.32, d, 0.05, w / 2 - 0.08, 0.32, 0),
    rb(w - 0.34, 0.1, d - 0.26, 0.04, 0, 0.36, 0.06))
  k.add(F.oak(), ...legs4(w, d, 0.12, 0.08, 0.022))
  return k.parts()
}

function table(top: THREE.Material, w: number, d: number, h: number, t = 0.04, legR = 0.025, legMat = F.leg()): Part[] {
  const k = new Kit()
  k.add(top, bx(w, t, d, 0, h - t, 0))
  k.add(legMat, ...legs4(w, d, h - t, 0.07, legR))
  return k.parts()
}

function coffeeTable(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(main, rb(1.2, 0.05, 0.62, 0.015, 0, 0.37, 0), bx(1.1, 0.025, 0.52, 0, 0.12, 0))
  k.add(F.leg(), ...legs4(1.2, 0.62, 0.37, 0.06, 0.018))
  return k.parts()
}

function sideTable(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(main, cy(0.25, 0.25, 0.03, 0, 0.52, 0, 24), cy(0.03, 0.03, 0.5, 0, 0.02, 0, 10))
  k.add(F.leg(), cy(0.18, 0.18, 0.02, 0, 0, 0, 20))
  return k.parts()
}

function tvUnit(main: THREE.Material): Part[] {
  const k = new Kit(), w = 1.8, d = 0.42
  k.add(main, rb(w, 0.42, d, 0.01, 0, 0.1, 0))
  k.add(F.leg(), ...legs4(w, d, 0.1, 0.1, 0.015))
  // fronts: two drawers and a gap
  k.add(F.black(), bx(0.5, 0.008, 0.01, -0.5, 0.31, d / 2), bx(0.5, 0.008, 0.01, 0.5, 0.31, d / 2))
  // a 55" TV on a stand
  k.add(F.black(), bx(1.24, 0.72, 0.05, 0, 0.6, -0.02), bx(0.3, 0.02, 0.2, 0, 0.52, -0.02), bx(0.06, 0.08, 0.04, 0, 0.53, -0.04))
  k.flat(F.screen(), bx(1.2, 0.68, 0.004, 0, 0.62, 0.006))
  return k.parts()
}

function bookcase(main: THREE.Material): Part[] {
  const k = new Kit(), w = 1.0, d = 0.34, h = 2.0, t = 0.025
  k.add(main, bx(t, h, d, -w / 2 + t / 2), bx(t, h, d, w / 2 - t / 2), bx(w, t, d, 0, h - t), bx(w - 2 * t, 0.012, 0.01, 0, 0, -d / 2 + 0.005).scale(1, h / 0.012, 1))
  const shelves = 5
  for (let i = 0; i < shelves; i++) k.add(main, bx(w - 2 * t, t, d - 0.02, 0, 0.06 + i * ((h - 0.1) / shelves)))
  // books on three of the shelves
  let n = 0
  for (const s of [1, 2, 4]) {
    let x = -w / 2 + t + 0.03
    const y = 0.06 + s * ((h - 0.1) / shelves) + t
    while (x < w / 2 - t - 0.06 && n < 60) {
      const bw = 0.025 + ((n * 7) % 5) * 0.006, bh = 0.2 + ((n * 13) % 7) * 0.012
      k.add(F.books[n % 4](), bx(bw, bh, 0.2, x + bw / 2, y, -0.03))
      x += bw + 0.002
      n++
      if (n % 11 === 0) x += 0.12
    }
  }
  return k.parts()
}

function floorLamp(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(F.leg(), cy(0.16, 0.16, 0.025, 0, 0, 0, 20), cy(0.012, 0.012, 1.4, 0, 0.02, 0, 8))
  k.add(main, cy(0.2, 0.14, 0.26, 0, 1.36, 0, 22))
  k.flat(lampGlass(), cy(0.13, 0.13, 0.02, 0, 1.37, 0, 18))
  return k.parts()
}

function rug(main: THREE.Material): Part[] {
  const k = new Kit()
  k.flat(main, bx(2.36, 0.012, 1.66))
  k.flat(F.rugEdge(), bx(2.4, 0.008, 1.7, 0, 0.001))
  return k.parts()
}

// ------------------------------------------------------------------ dining

function chairParts(k: Kit, main: THREE.Material, x: number, z: number, face: number) {
  // face: the way the sitter looks (radians about Y)
  const g: G[] = [rb(0.44, 0.05, 0.44, 0.015, 0, 0.44, 0), rb(0.42, 0.42, 0.03, 0.012, 0, 0.5, -0.2).rotateX(-0.08)]
  const l = [...legs4(0.4, 0.4, 0.44, 0.03, 0.014)]
  for (const p of g) k.add(main, rotY(p, face).translate(x, 0, z))
  for (const p of l) k.add(F.leg(), rotY(p, face).translate(x, 0, z))
}

function diningSet(main: THREE.Material, seats: 4 | 6): Part[] {
  const k = new Kit()
  const w = seats === 6 ? 1.8 : 1.2, d = 0.95
  for (const p of table(main, w, d, 0.75)) k.add(p.mat, p.geo)
  const per = seats / 2, step = w / per
  for (let i = 0; i < per; i++) {
    const x = -w / 2 + step * (i + 0.5)
    chairParts(k, F.walnut(), x, d / 2 + 0.22, Math.PI)
    chairParts(k, F.walnut(), x, -d / 2 - 0.22, 0)
  }
  return k.parts()
}

function chair(main: THREE.Material): Part[] {
  const k = new Kit()
  chairParts(k, main, 0, 0, Math.PI)
  return k.parts()
}

function barStool(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(main, cy(0.19, 0.19, 0.05, 0, 0.7, 0, 22))
  k.add(F.leg(), cy(0.025, 0.025, 0.7, 0, 0, 0, 8), cy(0.2, 0.2, 0.02, 0, 0, 0, 20), clean(new THREE.TorusGeometry(0.15, 0.01, 6, 20).rotateX(Math.PI / 2).translate(0, 0.28, 0)))
  return k.parts()
}

// ------------------------------------------------------------------ bedroom

function bed(main: THREE.Material, w: number): Part[] {
  const k = new Kit(), L = 2.05, z0 = -L / 2
  k.add(main, rb(w + 0.1, 0.3, L, 0.02, 0, 0.08, 0.02), rb(w + 0.14, 1.05, 0.08, 0.02, 0, 0, z0 - 0.02))
  k.add(F.leg(), ...legs4(w + 0.06, L - 0.04, 0.08, 0.06, 0.025))
  k.add(F.mattress(), rb(w, 0.22, L - 0.06, 0.05, 0, 0.36, 0.02))
  // duvet over the lower two-thirds, folded back
  k.add(F.linen(), rb(w + 0.04, 0.08, L * 0.66, 0.035, 0, 0.55, z0 + L * 0.34 + 0.02), rb(w + 0.04, 0.04, 0.22, 0.02, 0, 0.6, z0 + L * 0.34 - 0.08))
  const pw = w > 1.2 ? (w - 0.16) / 2 : w - 0.16
  for (const x of w > 1.2 ? [-pw / 2 - 0.04, pw / 2 + 0.04] : [0]) k.add(F.pillow(), rb(pw, 0.13, 0.42, 0.06, x, 0.57, z0 + 0.3))
  return k.parts()
}

function bunkBed(main: THREE.Material): Part[] {
  const k = new Kit(), w = 0.96, L = 2.0
  for (const x of [-w / 2 - 0.03, w / 2 + 0.03]) for (const z of [-L / 2, L / 2]) k.add(main, bx(0.06, 1.65, 0.06, x, 0, z))
  for (const y of [0.25, 1.15]) {
    k.add(main, bx(w + 0.1, 0.12, 0.04, 0, y, -L / 2), bx(w + 0.1, 0.12, 0.04, 0, y, L / 2), bx(0.04, 0.12, L, -w / 2 - 0.03, y), bx(0.04, 0.12, L, w / 2 + 0.03, y))
    k.add(F.mattress(), rb(w - 0.02, 0.16, L - 0.06, 0.04, 0, y + 0.08))
    k.add(F.linen(), rb(w, 0.05, L * 0.62, 0.02, 0, y + 0.24, L * 0.18))
    k.add(F.pillow(), rb(w * 0.7, 0.1, 0.36, 0.05, 0, y + 0.24, -L / 2 + 0.26))
  }
  k.add(main, bx(w + 0.1, 0.06, 0.04, 0, 1.45, L / 2 - 0.4)) // guard rail
  // ladder at the foot, on the open side
  for (const z of [L / 2 - 0.55, L / 2 - 0.15]) k.add(main, bx(0.04, 1.3, 0.04, w / 2 + 0.09, 0, z))
  for (let i = 0; i < 4; i++) k.add(main, tubeZ(0.015, 0.4, w / 2 + 0.09, 0.35 + i * 0.27, L / 2 - 0.35))
  return k.parts()
}

function nightstand(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(main, rb(0.46, 0.42, 0.4, 0.01, 0, 0.1, 0))
  k.add(F.leg(), ...legs4(0.46, 0.4, 0.1, 0.04, 0.012))
  k.add(F.leg(), bx(0.16, 0.012, 0.012, 0, 0.36, 0.205))
  // a small lamp
  k.add(F.ceramic(), cy(0.06, 0.05, 0.16, -0.08, 0.52, -0.05, 14))
  k.flat(lampGlass(), cy(0.11, 0.08, 0.14, -0.08, 0.68, -0.05, 16))
  return k.parts()
}

function wardrobe(main: THREE.Material, doors: number): Part[] {
  const k = new Kit(), w = 0.55 * doors, d = 0.6, h = 2.1
  k.add(main, bx(w, h - 0.08, d, 0, 0.08, 0))
  k.add(F.leg(), bx(w - 0.04, 0.08, d - 0.06, 0, 0, -0.02))
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + (w / doors) * (i + 0.5)
    k.add(F.leg(), bx(0.006, h - 0.16, 0.004, -w / 2 + (w / doors) * i, 0.12, d / 2 + 0.002))
    k.add(F.chrome(), bx(0.02, 0.4, 0.025, x + (i % 2 ? -1 : 1) * (w / doors / 2 - 0.06), 0.9, d / 2 + 0.012))
  }
  return k.parts()
}

function dresser(main: THREE.Material): Part[] {
  const k = new Kit(), w = 1.2, d = 0.46
  k.add(main, rb(w, 0.72, d, 0.01, 0, 0.1, 0))
  k.add(F.leg(), ...legs4(w, d, 0.1, 0.05, 0.015))
  for (let r = 0; r < 3; r++) for (const x of [-0.3, 0.3]) k.add(F.chrome(), bx(0.14, 0.015, 0.02, x, 0.24 + r * 0.22, d / 2 + 0.01))
  k.add(main, bx(0.72, 0.9, 0.03, 0, 0.82, -d / 2 + 0.05))
  k.flat(F.mirror(), bx(0.66, 0.84, 0.006, 0, 0.85, -d / 2 + 0.068))
  return k.parts()
}

function cot(main: THREE.Material): Part[] {
  const k = new Kit(), w = 0.66, L = 1.26, h = 0.95
  for (const x of [-w / 2, w / 2]) for (const z of [-L / 2, L / 2]) k.add(main, bx(0.05, h, 0.05, x, 0, z))
  for (const y of [0.3, h - 0.04]) k.add(main, bx(w, 0.04, 0.04, 0, y, -L / 2), bx(w, 0.04, 0.04, 0, y, L / 2), bx(0.04, 0.04, L, -w / 2), bx(0.04, 0.04, L, w / 2))
  for (let i = 1; i < 10; i++) for (const x of [-w / 2, w / 2]) k.add(main, bx(0.02, h - 0.34, 0.02, x, 0.32, -L / 2 + (L / 10) * i))
  k.add(F.mattress(), rb(w - 0.04, 0.1, L - 0.04, 0.03, 0, 0.32))
  return k.parts()
}

// ------------------------------------------------------------------ kitchen

const worktop = () => mat('int-worktop', '#3a3936', 0.35)

function baseRun(main: THREE.Material, w: number, sink: boolean): Part[] {
  const k = new Kit(), d = 0.6
  k.add(F.black(), bx(w - 0.02, 0.1, d - 0.06, 0, 0, -0.04)) // plinth
  k.add(main, bx(w, 0.76, d - 0.02, 0, 0.1, -0.01))
  const n = Math.round(w / 0.6)
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.6 * i
    if (i) k.add(F.black(), bx(0.004, 0.74, 0.004, x, 0.11, d / 2))
    k.add(F.chrome(), bx(0.3, 0.012, 0.02, x + 0.3, 0.8, d / 2 + 0.01))
  }
  k.add(worktop(), bx(w + 0.02, 0.04, d + 0.02, 0, 0.86, 0))
  if (sink) {
    k.add(F.steel(), bx(0.56, 0.006, 0.42, -w / 4, 0.902, 0.02), bx(0.5, 0.18, 0.36, -w / 4, 0.72, 0.02))
    k.add(F.chrome(), cy(0.018, 0.018, 0.26, -w / 4, 0.9, -0.22, 10), tubeZ(0.012, 0.2, -w / 4, 1.15, -0.13))
  }
  return k.parts()
}

function wallCabinets(main: THREE.Material): Part[] {
  // hangs at 1.45–2.15 m: place it against a wall with its back to the wall
  const k = new Kit(), w = 1.2, d = 0.35, y = 1.45
  k.add(main, bx(w, 0.7, d, 0, y, 0))
  for (const x of [-0.06, 0.06]) k.add(F.chrome(), bx(0.012, 0.12, 0.02, x, y + 0.04, d / 2 + 0.01))
  k.add(F.black(), bx(0.004, 0.68, 0.004, 0, y + 0.01, d / 2))
  return k.parts()
}

function cooker(main: THREE.Material): Part[] {
  const k = new Kit(), w = 0.6, d = 0.6
  k.add(main, rb(w, 0.88, d, 0.01, 0, 0, 0))
  k.add(F.black(), bx(w - 0.04, 0.012, d - 0.04, 0, 0.88, 0)) // glass hob
  for (const [x, z, r] of [[-0.14, -0.13, 0.09], [0.14, -0.13, 0.07], [-0.14, 0.13, 0.07], [0.14, 0.13, 0.09]] as const) k.add(F.leg(), cy(r, r, 0.004, x, 0.892, z, 20))
  k.flat(F.screen(), bx(0.5, 0.36, 0.006, 0, 0.3, d / 2)) // oven window
  k.add(F.chrome(), tubeX(0.012, 0.46, 0, 0.74, d / 2 + 0.04))
  for (let i = 0; i < 4; i++) k.add(F.black(), tubeZ(0.02, 0.03, -0.21 + i * 0.14, 0.81, d / 2 + 0.015))
  return k.parts()
}

function fridge(main: THREE.Material): Part[] {
  const k = new Kit(), w = 0.84, d = 0.7, h = 1.82
  k.add(main, rb(w, h, d, 0.03, 0, 0.02, 0))
  k.add(F.black(), bx(0.006, h - 0.1, 0.006, 0, 0.06, d / 2 + 0.002), bx(w - 0.02, 0.04, d - 0.06, 0, 0, -0.02))
  for (const x of [-0.04, 0.04]) k.add(F.chrome(), bx(0.02, 0.7, 0.03, x, 0.75, d / 2 + 0.02))
  return k.parts()
}

function island(main: THREE.Material): Part[] {
  const k = new Kit(), w = 1.8, d = 0.9
  k.add(F.black(), bx(w - 0.1, 0.1, d - 0.36, 0, 0, -0.12))
  k.add(main, bx(w, 0.76, d - 0.3, 0, 0.1, -0.15))
  k.add(worktop(), bx(w + 0.04, 0.04, d + 0.02, 0, 0.86, 0))
  for (let i = 0; i < 3; i++) {
    const x = -0.6 + i * 0.6
    // stools on the overhang side
    k.add(F.walnut(), cy(0.17, 0.17, 0.045, x, 0.64, d / 2 + 0.18, 20))
    k.add(F.leg(), cy(0.022, 0.022, 0.64, x, 0, d / 2 + 0.18, 8), cy(0.18, 0.18, 0.02, x, 0, d / 2 + 0.18, 18))
  }
  return k.parts()
}

/** a stone island, waterfall ends, with three stools on the overhang side */
function islandStone(main: THREE.Material): Part[] {
  const k = new Kit(), w = 2.4, d = 1.0, h = 0.92, t = 0.06
  k.add(main, bx(w, t, d, 0, h - t, 0), bx(t, h - t, d, -w / 2 + t / 2, 0, 0), bx(t, h - t, d, w / 2 - t / 2, 0, 0))
  k.add(F.black(), bx(w - 2 * t - 0.02, h - t - 0.12, d - 0.38, 0, 0.1, -0.17))
  for (let i = 0; i < 3; i++) {
    const x = -0.75 + i * 0.75
    k.add(F.pillow(), cy(0.2, 0.2, 0.06, x, 0.66, d / 2 + 0.1, 20), bx(0.36, 0.26, 0.05, x, 0.72, d / 2 + 0.28))
    k.add(F.leg(), cy(0.015, 0.015, 0.66, x - 0.14, 0, d / 2 + 0.1, 6), cy(0.015, 0.015, 0.66, x + 0.14, 0, d / 2 + 0.1, 6))
  }
  return k.parts()
}

/** glowing LED, always on (unlike lamps, which follow the time of day) */
const led = () => mat('int-led', '#fff6e6', 0.3, { emissive: '#ffd9a0', ei: 1.4 })
const CEIL = 2.8

/** three pendants in a row, hung from a 2.8 m ceiling to about 1.8 m */
function pendants(main: THREE.Material): Part[] {
  const k = new Kit()
  for (const x of [-0.75, 0, 0.75]) {
    k.add(F.leg(), cy(0.004, 0.004, CEIL - 2.08, x, 2.08, 0, 4), cy(0.05, 0.05, 0.02, x, CEIL - 0.02, 0, 12))
    k.add(main, clean(new THREE.CylinderGeometry(0.06, 0.15, 0.26, 20, 1, true).translate(x, 1.95, 0)))
    k.flat(led(), cy(0.13, 0.13, 0.01, x, 1.82, 0, 20))
  }
  return k.parts()
}

/** a halo ring of light on three wires */
function ringLight(main: THREE.Material): Part[] {
  const k = new Kit(), r = 0.6, y = 2.05
  k.add(main, clean(new THREE.TorusGeometry(r, 0.025, 10, 64).rotateX(Math.PI / 2).translate(0, y, 0)))
  k.flat(led(), clean(new THREE.TorusGeometry(r, 0.012, 6, 64).rotateX(Math.PI / 2).translate(0, y - 0.022, 0)))
  for (const a of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) k.add(F.leg(), cy(0.003, 0.003, CEIL - y, Math.cos(a) * r, y, Math.sin(a) * r, 4))
  return k.parts()
}

/** a ceiling track with five spotlights angled down */
function trackLight(main: THREE.Material): Part[] {
  const k = new Kit(), L = 2.4
  k.add(main, bx(L, 0.035, 0.035, 0, CEIL - 0.035, 0))
  for (let i = 0; i < 5; i++) {
    const x = -L / 2 + 0.2 + (L - 0.4) * (i / 4)
    k.add(main, cy(0.045, 0.045, 0.17, x, CEIL - 0.24, 0, 16), bx(0.02, 0.06, 0.02, x, CEIL - 0.07, 0))
    k.flat(led(), cy(0.038, 0.038, 0.008, x, CEIL - 0.245, 0, 16))
  }
  return k.parts()
}

/** a stone feature wall, floor to ceiling, with a long linear fire */
function fireplace(main: THREE.Material): Part[] {
  const k = new Kit(), w = 2.4, d = 0.45
  k.add(main, bx(w, 0.45, d, 0, 0, 0), bx(w, CEIL - 1.05, d, 0, 1.05, 0), bx(0.3, 0.6, d, -w / 2 + 0.15, 0.45, 0), bx(0.3, 0.6, d, w / 2 - 0.15, 0.45, 0))
  k.add(F.black(), bx(w - 0.6, 0.6, d - 0.12, 0, 0.45, -0.06))
  k.flat(mat('int-fire', '#ff8a2a', 0.5, { emissive: '#ff6a10', ei: 2.2 }), bx(w - 0.9, 0.12, 0.08, 0, 0.47, 0.05))
  k.flat(F.glass(), bx(w - 0.6, 0.58, 0.01, 0, 0.46, d / 2 - 0.01))
  return k.parts()
}

// ------------------------------------------------------------------ bathroom

function toilet(): Part[] {
  const k = new Kit()
  k.add(F.ceramic(),
    rb(0.36, 0.38, 0.18, 0.04, 0, 0.42, -0.25), // cistern
    cy(0.13, 0.17, 0.4, 0, 0, 0.02, 20).scale(1, 1, 1.25), // bowl
  )
  k.add(F.white(), cy(0.19, 0.19, 0.03, 0, 0.4, 0.04, 22).scale(1, 1, 1.2))
  k.add(F.chrome(), bx(0.06, 0.012, 0.02, 0.1, 0.78, -0.25))
  return k.parts()
}

function vanity(main: THREE.Material): Part[] {
  const k = new Kit(), w = 0.8, d = 0.48
  k.add(main, rb(w, 0.5, d, 0.01, 0, 0.28, 0))
  k.add(F.ceramic(), rb(w + 0.02, 0.06, d + 0.02, 0.015, 0, 0.78, 0))
  k.add(F.ceramic(), cy(0.2, 0.17, 0.1, 0, 0.84, 0.02, 24).scale(1.2, 1, 0.9))
  k.add(F.chrome(), cy(0.015, 0.015, 0.2, 0, 0.84, -0.16, 10), tubeZ(0.01, 0.1, 0, 1.02, -0.11))
  k.add(F.leg(), bx(w - 0.1, 0.012, 0.012, 0, 0.62, d / 2 + 0.005))
  k.flat(F.mirror(), bx(0.7, 0.8, 0.012, 0, 1.15, -d / 2 + 0.01))
  return k.parts()
}

function shower(): Part[] {
  const k = new Kit(), s = 0.9, h = 2.0
  k.add(F.ceramic(), rb(s, 0.06, s, 0.02, 0, 0, 0))
  k.flat(F.glass(), bx(s, h, 0.008, 0, 0.06, s / 2 - 0.004), bx(0.008, h, s, s / 2 - 0.004, 0.06, 0))
  k.add(F.chrome(), bx(s, 0.02, 0.02, 0, h + 0.05, s / 2 - 0.004), bx(0.02, 0.02, s, s / 2 - 0.004, h + 0.05, 0),
    cy(0.012, 0.012, 1.2, -s / 2 + 0.06, 0.9, -s / 2 + 0.06, 8), cy(0.1, 0.1, 0.015, -s / 2 + 0.2, 1.95, -s / 2 + 0.2, 18), tubeX(0.01, 0.16, -s / 2 + 0.12, 2.0, -s / 2 + 0.2))
  return k.parts()
}

function bathtub(): Part[] {
  // a shell with a rolled rim, water inside, taps at the head end
  const k = new Kit(), w = 1.7, d = 0.75, h = 0.56, t = 0.08
  k.add(F.ceramic(),
    rb(w, 0.14, d, 0.04, 0, 0, 0),
    rb(w, h, t, 0.03, 0, 0, -d / 2 + t / 2), rb(w, h, t, 0.03, 0, 0, d / 2 - t / 2),
    rb(t, h, d, 0.03, -w / 2 + t / 2, 0, 0), rb(t, h, d, 0.03, w / 2 - t / 2, 0, 0))
  k.flat(F.water(), bx(w - 2 * t, 0.01, d - 2 * t, 0, h - 0.16, 0))
  k.add(F.chrome(), cy(0.018, 0.018, 0.14, -w / 2 + 0.04, h, 0, 10), tubeX(0.012, 0.14, -w / 2 + 0.11, h + 0.13, 0))
  return k.parts()
}

// ------------------------------------------------------------------ office, laundry, garage

function desk(main: THREE.Material): Part[] {
  const k = new Kit(), w = 1.4, d = 0.7
  k.add(main, bx(w, 0.035, d, 0, 0.72, 0))
  k.add(F.leg(), bx(0.05, 0.72, d - 0.1, -w / 2 + 0.06), bx(0.05, 0.72, d - 0.1, w / 2 - 0.06), bx(w - 0.16, 0.05, 0.03, 0, 0.62, -d / 2 + 0.08))
  k.add(F.black(), bx(0.6, 0.36, 0.03, 0, 0.88, -0.18), bx(0.06, 0.14, 0.04, 0, 0.755, -0.2), bx(0.22, 0.012, 0.16, 0, 0.755, -0.2), bx(0.44, 0.015, 0.14, 0, 0.755, 0.1))
  k.flat(F.screen(), bx(0.57, 0.33, 0.004, 0, 0.895, -0.164))
  return k.parts()
}

function officeChair(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(main, rb(0.5, 0.08, 0.48, 0.03, 0, 0.45, 0.02), rb(0.46, 0.55, 0.06, 0.03, 0, 0.56, -0.24).rotateX(-0.1).translate(0, 0, -0.04))
  k.add(F.leg(), cy(0.03, 0.03, 0.36, 0, 0.09, 0, 10))
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    k.add(F.leg(), rotY(bx(0.04, 0.03, 0.3, 0, 0.06, 0.15), a))
    k.add(F.black(), cy(0.025, 0.025, 0.05, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3, 8))
  }
  for (const x of [-0.27, 0.27]) k.add(F.black(), bx(0.04, 0.2, 0.04, x, 0.5, -0.05), bx(0.06, 0.03, 0.26, x, 0.7, 0))
  return k.parts()
}

function washer(main: THREE.Material): Part[] {
  const k = new Kit()
  k.add(main, rb(0.6, 0.85, 0.6, 0.02, 0, 0, 0))
  k.add(F.chrome(), clean(new THREE.TorusGeometry(0.17, 0.025, 8, 28).translate(0, 0.42, 0.305)))
  k.flat(F.glass(), clean(new THREE.CylinderGeometry(0.15, 0.15, 0.01, 24).rotateX(Math.PI / 2).translate(0, 0.42, 0.31)))
  k.add(F.black(), bx(0.56, 0.08, 0.01, 0, 0.72, 0.302), clean(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14).rotateX(Math.PI / 2).translate(0.2, 0.76, 0.31)))
  return k.parts()
}

function workbench(main: THREE.Material): Part[] {
  const k = new Kit(), w = 1.8, d = 0.7
  k.add(F.oak(), bx(w, 0.05, d, 0, 0.85, 0), bx(w - 0.1, 0.03, d - 0.12, 0, 0.18, 0))
  k.add(main, ...legs4(w, d, 0.85, 0.05, 0.03, false), bx(0.5, 0.5, d - 0.1, w / 2 - 0.32, 0.3, 0))
  k.add(F.pegboard(), bx(w, 1.0, 0.02, 0, 0.9, -d / 2 + 0.01))
  k.add(F.leg(), bx(0.03, 0.25, 0.03, -0.6, 1.3, -d / 2 + 0.04), bx(0.25, 0.03, 0.03, -0.25, 1.5, -d / 2 + 0.04), bx(0.03, 0.2, 0.03, 0.1, 1.2, -d / 2 + 0.04), cy(0.06, 0.06, 0.12, 0.5, 0.9, 0, 14))
  for (const x of [w / 2 - 0.32]) for (const y of [0.42, 0.62]) k.add(F.chrome(), bx(0.16, 0.012, 0.02, x, y, d / 2 - 0.04))
  return k.parts()
}

function car(paint: THREE.Material): Part[] {
  // a family saloon, 4.5 m, nose towards +Z: body, glasshouse, roof and pillars
  const k = new Kit(), w = 1.8, L = 4.5, cz = -0.2, cl = 2.3
  k.add(paint, rb(w, 0.6, L, 0.16, 0, 0.26, 0))
  k.flat(F.screen(), rb(w - 0.18, 0.4, cl, 0.12, 0, 0.84, cz))
  k.add(paint, rb(w - 0.2, 0.07, cl - 0.5, 0.03, 0, 1.24, cz - 0.05))
  for (const x of [-(w - 0.2) / 2 + 0.03, (w - 0.2) / 2 - 0.03]) {
    k.add(paint, bx(0.06, 0.42, 0.08, x, 0.84, cz + cl / 2 - 0.2).rotateX(0), bx(0.06, 0.42, 0.1, x, 0.84, cz), bx(0.06, 0.42, 0.12, x, 0.84, cz - cl / 2 + 0.2))
  }
  for (const z of [-1.4, 1.35]) for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
    k.add(F.rubber(), wheelX(0.33, 0.22, x, 0.33, z))
    k.add(F.steel(), wheelX(0.2, 0.225, x, 0.33, z))
  }
  k.flat(lampGlass(), bx(0.32, 0.08, 0.02, -0.6, 0.62, L / 2 - 0.02), bx(0.32, 0.08, 0.02, 0.6, 0.62, L / 2 - 0.02))
  k.add(mat('int-tail', '#a01818', 0.3), bx(0.36, 0.08, 0.02, -0.6, 0.66, -L / 2 + 0.02), bx(0.36, 0.08, 0.02, 0.6, 0.66, -L / 2 + 0.02))
  k.add(F.black(), bx(0.7, 0.14, 0.02, 0, 0.4, L / 2 - 0.005), bx(0.1, 0.05, 0.12, -w / 2 - 0.02, 0.92, 0.75), bx(0.1, 0.05, 0.12, w / 2 + 0.02, 0.92, 0.75))
  return k.parts()
}

// ------------------------------------------------------------------ the list

/** id → builder; `main` is the chosen finish (or the asset's first one) */
const BUILDERS: Record<string, (main: THREE.Material) => Part[]> = {
  'int.sofa3': (m) => sofa(m, 3, 2.2),
  'int.sofa2': (m) => sofa(m, 2, 1.6),
  'int.sofaL': cornerSofa,
  'int.armchair': armchair,
  'int.coffee': coffeeTable,
  'int.sidetable': sideTable,
  'int.tvunit': tvUnit,
  'int.bookcase': bookcase,
  'int.floorlamp': floorLamp,
  'int.rug': rug,
  'int.dining6': (m) => diningSet(m, 6),
  'int.dining4': (m) => diningSet(m, 4),
  'int.chair': chair,
  'int.barstool': barStool,
  'int.bedking': (m) => bed(m, 1.8),
  'int.bedqueen': (m) => bed(m, 1.5),
  'int.bedsingle': (m) => bed(m, 0.95),
  'int.bunk': bunkBed,
  'int.nightstand': nightstand,
  'int.wardrobe2': (m) => wardrobe(m, 2),
  'int.wardrobe3': (m) => wardrobe(m, 3),
  'int.dresser': dresser,
  'int.cot': cot,
  'int.kbase': (m) => baseRun(m, 1.2, false),
  'int.ksink': (m) => baseRun(m, 1.2, true),
  'int.kwall': wallCabinets,
  'int.cooker': cooker,
  'int.fridge': fridge,
  'int.island': island,
  'int.islandstone': islandStone,
  'int.pendants': pendants,
  'int.ringlight': ringLight,
  'int.tracklight': trackLight,
  'int.fireplace': fireplace,
  'int.toilet': () => toilet(),
  'int.vanity': vanity,
  'int.shower': () => shower(),
  'int.bathtub': () => bathtub(),
  'int.desk': desk,
  'int.officechair': officeChair,
  'int.washer': washer,
  'int.workbench': workbench,
  'int.car': car,
}

export const interiorIds = () => Object.keys(BUILDERS)

/** the parts of an interior piece, or [] for an unknown id */
export function interior(id: string, material: string | null, fallback: string): Part[] {
  const b = BUILDERS[id]
  if (!b) return []
  const parts = b(swatch(material ?? fallback))
  // centre the footprint (a set with stools on one side would otherwise sit off its handle)
  const box = new THREE.Box3()
  for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!) }
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2
  if (Math.abs(cx) > 1e-4 || Math.abs(cz) > 1e-4) for (const p of parts) { p.geo.translate(-cx, 0, -cz); p.geo.computeBoundingSphere() }
  return parts
}
