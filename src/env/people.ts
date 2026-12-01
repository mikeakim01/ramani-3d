/**
 * 3D people: a rigged, skinned body (one SkinnedMesh, 16 bones) with keyframed animation
 * clips played by three.js' AnimationMixer. Built in code, so they ship with the app and
 * carry no licence questions; a GLB character (e.g. CC0 Quaternius) can replace one later
 * through the catalogue's `file` field.
 *
 * The body faces +Z with its feet on y = 0 in the standing pose.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PersonClip } from './catalog'

export interface Look {
  build: 'slim' | 'average' | 'broad'
  skin: string
  hair: string
  top: string
  bottom: string
  shoes: string
  outfit: 'casual' | 'smart' | 'dress' | 'kitenge' | 'sport'
}

export const SKIN_TONES = ['#5a3825', '#7a4a2f', '#9a6440', '#c08a5e', '#e0b48e', '#f1cfb1']
export const OUTFITS: { id: Look['outfit']; label: string }[] = [
  { id: 'casual', label: 'Casual (T-shirt, trousers)' },
  { id: 'smart', label: 'Smart (shirt, trousers)' },
  { id: 'sport', label: 'Sport (short sleeves, shorts)' },
  { id: 'dress', label: 'Dress' },
  { id: 'kitenge', label: 'Kitenge print' },
]
export const BUILDS: { id: Look['build']; label: string }[] = [
  { id: 'slim', label: 'Slim' },
  { id: 'average', label: 'Average' },
  { id: 'broad', label: 'Broad' },
]

/** a sensible default look per character */
export function defaultLook(asset: string, seed = 0): Look {
  const r = (n: number) => (seed * 9301 + 49297 + n * 233) % 233280 / 233280
  const pick = <T,>(a: T[], n: number) => a[Math.floor(r(n) * a.length) % a.length]
  const skin = pick(SKIN_TONES, 1)
  const female = asset === 'person.woman' || asset === 'person.girl'
  return {
    build: 'average',
    skin,
    hair: asset === 'person.elder' ? '#bdbab4' : pick(['#1d1612', '#2b1d14', '#3d2a1c', '#121212'], 2),
    top: pick(female ? ['#c2306a', '#2e7d6b', '#f0c23a', '#6a3fa0', '#e8e4dc'] : ['#2f4f7f', '#e8e4dc', '#8a3b2a', '#3f6b3a', '#222222'], 3),
    bottom: pick(['#2b3a55', '#3a3a3a', '#6b5a45', '#d8d2c4'], 4),
    shoes: pick(['#1e1e1e', '#5a3c26', '#e8e8e8'], 5),
    outfit: female && asset === 'person.woman' ? (r(6) > 0.5 ? 'dress' : 'kitenge') : asset === 'person.elder' ? 'smart' : asset.endsWith('boy') || asset.endsWith('girl') ? (r(7) > 0.5 ? 'sport' : 'casual') : 'casual',
  }
}

// ------------------------------------------------------------------ body plan

interface Body {
  height: number
  /** widths */
  shoulder: number
  hip: number
  chest: number
  /** lengths (m) */
  thigh: number
  shin: number
  upperArm: number
  forearm: number
  torso: number
  neck: number
  head: number
  female: boolean
  child: boolean
  stoop: number
}

function bodyOf(asset: string, build: Look['build']): Body {
  const k = build === 'slim' ? 0.88 : build === 'broad' ? 1.16 : 1
  const adult = (h: number, female: boolean): Body => ({
    height: h,
    shoulder: (female ? 0.36 : 0.42) * (0.92 + 0.08 * k),
    hip: (female ? 0.36 : 0.32) * k,
    chest: (female ? 0.2 : 0.22) * k,
    thigh: h * 0.245, shin: h * 0.245, upperArm: h * 0.17, forearm: h * 0.15,
    torso: h * 0.3, neck: h * 0.05, head: h * 0.13, female, child: false, stoop: 0,
  })
  switch (asset) {
    case 'person.woman': return adult(1.64, true)
    case 'person.elder': return { ...adult(1.7, false), stoop: 10 }
    case 'person.boy': case 'person.girl': {
      const h = asset === 'person.boy' ? 1.25 : 1.2
      return { height: h, shoulder: 0.28 * k, hip: 0.24 * k, chest: 0.15 * k, thigh: h * 0.235, shin: h * 0.235, upperArm: h * 0.16, forearm: h * 0.14, torso: h * 0.29, neck: h * 0.04, head: h * 0.17, female: asset === 'person.girl', child: true, stoop: 0 }
    }
    default: return adult(1.76, false)
  }
}

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'] as const
type BoneName = (typeof BONES)[number]

interface Rig { bones: Record<BoneName, THREE.Bone>; list: THREE.Bone[]; hipY: number }

function makeRig(b: Body): Rig {
  const hipY = b.thigh + b.shin + 0.07
  const mk = (n: BoneName, x: number, y: number, z = 0) => { const o = new THREE.Bone(); o.name = n; o.position.set(x, y, z); return o }
  const bones = {
    hips: mk('hips', 0, hipY),
    spine: mk('spine', 0, b.torso * 0.25),
    chest: mk('chest', 0, b.torso * 0.4),
    neck: mk('neck', 0, b.torso * 0.35),
    head: mk('head', 0, b.neck),
    armL: mk('armL', b.shoulder / 2, b.torso * 0.3),
    foreL: mk('foreL', 0, -b.upperArm),
    handL: mk('handL', 0, -b.forearm),
    armR: mk('armR', -b.shoulder / 2, b.torso * 0.3),
    foreR: mk('foreR', 0, -b.upperArm),
    handR: mk('handR', 0, -b.forearm),
    thighL: mk('thighL', b.hip * 0.3, -0.04),
    shinL: mk('shinL', 0, -b.thigh),
    footL: mk('footL', 0, -b.shin),
    thighR: mk('thighR', -b.hip * 0.3, -0.04),
    shinR: mk('shinR', 0, -b.thigh),
    footR: mk('footR', 0, -b.shin),
  } as Record<BoneName, THREE.Bone>
  const P: [BoneName, BoneName][] = [['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['neck', 'head'], ['chest', 'armL'], ['armL', 'foreL'], ['foreL', 'handL'], ['chest', 'armR'], ['armR', 'foreR'], ['foreR', 'handR'], ['hips', 'thighL'], ['thighL', 'shinL'], ['shinL', 'footL'], ['hips', 'thighR'], ['thighR', 'shinR'], ['shinR', 'footR']]
  for (const [a, c] of P) bones[a].add(bones[c])
  bones.hips.updateMatrixWorld(true)
  return { bones, list: BONES.map((n) => bones[n]), hipY }
}

// ------------------------------------------------------------------ skinned geometry

const tmp = new THREE.Vector3()

/**
 * The body as one geometry, skinned rigidly to the bones (each part to one bone), with the
 * vertices near a joint shared half-and-half with the parent bone so bends stay closed.
 */
function bodyGeometry(b: Body, look: Look, rig: Rig): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const idx = (n: BoneName) => BONES.indexOf(n)
  const world = (n: BoneName) => rig.bones[n].getWorldPosition(new THREE.Vector3())
  const C = (hex: string) => new THREE.Color(hex)
  const kitenge = look.outfit === 'kitenge'
  const top = C(look.top), bottom = C(look.bottom), skin = C(look.skin), hair = C(look.hair), shoes = C(look.shoes)

  /** add a part: geometry in world space, bone, colour, optional soft joint with parent */
  const add = (g: THREE.BufferGeometry, bone: BoneName, colour: THREE.Color | ((y: number, x: number, z: number) => THREE.Color), soft?: { parent: BoneName; y: number; band: number }) => {
    // keep the index so normals are smooth across each part
    const n = g.index ? g : g.toNonIndexed()
    for (const k of Object.keys(n.attributes)) if (k !== 'position') n.deleteAttribute(k)
    n.computeVertexNormals()
    const p = n.attributes.position as THREE.BufferAttribute
    const si = new Uint16Array(p.count * 4), sw = new Float32Array(p.count * 4), col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      tmp.fromBufferAttribute(p, i)
      si[i * 4] = idx(bone); sw[i * 4] = 1
      if (soft) {
        const d = Math.abs(tmp.y - soft.y)
        if (d < soft.band) { const w = 0.5 * (1 - d / soft.band); si[i * 4 + 1] = idx(soft.parent); sw[i * 4] = 1 - w; sw[i * 4 + 1] = w }
      }
      const c = typeof colour === 'function' ? colour(tmp.y, tmp.x, tmp.z) : colour
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b
    }
    n.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4))
    n.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4))
    n.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    parts.push(n)
  }
  /** a limb segment from joint a to joint b, radius r0 → r1 */
  const limb = (a: THREE.Vector3, c: THREE.Vector3, r0: number, r1: number, seg = 10) => {
    const L = a.distanceTo(c)
    const g = new THREE.CylinderGeometry(r1, r0, L + r0 * 0.6, seg, 8)
    const mid = a.clone().add(c).multiplyScalar(0.5)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize()))
    g.translate(mid.x, mid.y, mid.z)
    return g
  }
  const ball = (p: THREE.Vector3, r: number, sx = 1, sy = 1, sz = 1, seg = 14) => new THREE.SphereGeometry(r, seg, Math.max(8, seg - 2)).scale(sx, sy, sz).translate(p.x, p.y, p.z)

  const hips = world('hips'), chest = world('chest'), neck = world('neck'), head = world('head')
  // kitenge: bold diagonal wax-print bands in vertex colour (the mesh is fine enough for it)
  const print = (base: THREE.Color) => (y: number, x: number, z: number) => {
    const a = Math.atan2(x, z)
    const v = Math.sin(y * 34 + a * 3)
    return v > 0.55 ? C('#f0c23a') : v < -0.7 ? C('#1d1d1d') : base
  }
  const topCol = kitenge ? print(top) : top

  // torso: pelvis, belly and chest as soft lathed shapes
  const torsoLen = chest.y - hips.y + b.torso * 0.35
  const profile = new THREE.SplineCurve([
    new THREE.Vector2(0.001, -0.06), new THREE.Vector2(b.hip * 0.5, -0.02), new THREE.Vector2(b.hip * 0.52, 0.06),
    new THREE.Vector2(b.hip * 0.46, torsoLen * 0.35), new THREE.Vector2(b.shoulder * 0.42, torsoLen * 0.72),
    new THREE.Vector2(b.shoulder * 0.46, torsoLen * 0.88), new THREE.Vector2(b.shoulder * 0.3, torsoLen * 1.0), new THREE.Vector2(0.001, torsoLen * 1.02),
  ]).getPoints(26)
  const lathe = new THREE.LatheGeometry(profile, 20)
  lathe.scale(1, 1, b.chest / (b.shoulder * 0.46) * 0.55 + 0.25)
  lathe.translate(0, hips.y, 0)
  const waist = hips.y + torsoLen * 0.28
  const onePiece = look.outfit === 'dress' || (kitenge && b.female)
  const torsoCol = (y: number, x: number, z: number) => (y < waist && !onePiece ? bottom : typeof topCol === 'function' ? topCol(y, x, z) : topCol)
  // lower torso follows the hips, upper the chest
  const lower = lathe.clone(), upper = lathe
  add(lower, 'spine', torsoCol, { parent: 'hips', y: hips.y + 0.04, band: 0.1 })
  void upper
  if (b.female && !b.child) add(ball(new THREE.Vector3(0, chest.y - 0.02, b.chest * 0.32), b.chest * 0.42, 1.6, 0.8, 0.8), 'chest', topCol as THREE.Color | ((y: number, x: number, z: number) => THREE.Color))

  // neck and head
  add(limb(neck, head, b.head * 0.22, b.head * 0.2, 8), 'neck', skin)
  const hc = head.clone().add(new THREE.Vector3(0, b.head * 0.48, 0))
  add(ball(hc, b.head * 0.42, 0.9, 1.08, 0.98, 14), 'head', skin)
  // hair: a cap over the back and top of the head (longer for women and girls)
  const hairCap = new THREE.SphereGeometry(b.head * 0.45, 14, 10, 0, Math.PI * 2, 0, Math.PI * (b.female ? 0.62 : 0.48))
  hairCap.scale(0.94, 1.08, 1.02).rotateX(-0.25).translate(hc.x, hc.y + b.head * 0.03, hc.z - 0.01)
  add(hairCap, 'head', hair)
  if (b.female) add(ball(new THREE.Vector3(0, hc.y + b.head * 0.05, hc.z - b.head * 0.42), b.head * 0.22), 'head', hair)
  // eyes and nose so the facing is clear
  for (const s of [-1, 1]) add(ball(new THREE.Vector3(s * b.head * 0.14, hc.y + b.head * 0.04, hc.z + b.head * 0.37), b.head * 0.045, 1, 1, 0.6, 6), 'head', C('#1a1410'))
  add(ball(new THREE.Vector3(0, hc.y - b.head * 0.06, hc.z + b.head * 0.4), b.head * 0.06, 0.8, 1, 0.9, 6), 'head', skin)

  // arms
  const short = look.outfit === 'casual' || look.outfit === 'sport' || look.outfit === 'dress'
  for (const side of ['L', 'R'] as const) {
    const sh = world(`arm${side}`), el = world(`fore${side}`), wr = world(`hand${side}`)
    const sleeve = short ? (y: number) => (y > sh.y - b.upperArm * 0.45 ? top : skin) : topCol
    add(limb(sh, el, b.chest * 0.26, b.chest * 0.22), `arm${side}`, sleeve as THREE.Color, { parent: 'chest', y: sh.y, band: 0.05 })
    add(ball(sh, b.chest * 0.3), `arm${side}`, top)
    add(limb(el, wr, b.chest * 0.21, b.chest * 0.17), `fore${side}`, short ? skin : topCol as THREE.Color, { parent: `arm${side}`, y: el.y, band: 0.05 })
    add(ball(wr.clone().add(new THREE.Vector3(0, -b.forearm * 0.22, 0.01)), b.chest * 0.22, 0.7, 1.3, 0.9, 8), `hand${side}`, skin)
  }

  // legs: trousers, shorts or a dress
  const dress = look.outfit === 'dress' || (look.outfit === 'kitenge' && b.female)
  for (const side of ['L', 'R'] as const) {
    const hp = world(`thigh${side}`), kn = world(`shin${side}`), an = world(`foot${side}`)
    const shorts = look.outfit === 'sport'
    const legTop = dress ? skin : bottom
    add(limb(hp, kn, b.hip * 0.33, b.hip * 0.25), `thigh${side}`, shorts ? (y: number) => (y > kn.y + b.thigh * 0.45 ? bottom : skin) : legTop, { parent: 'hips', y: hp.y, band: 0.06 })
    add(limb(kn, an, b.hip * 0.24, b.hip * 0.16), `shin${side}`, shorts || dress ? skin : bottom, { parent: `thigh${side}`, y: kn.y, band: 0.06 })
    const foot = new THREE.BoxGeometry(b.hip * 0.3, 0.07, b.height * 0.15)
    foot.translate(an.x, 0.035, an.z + b.height * 0.035)
    add(foot, `foot${side}`, shoes)
  }
  if (dress) {
    // a flared skirt from the waist to just below the knee, skinned to the hips
    const k = world('shinL')
    const skirt = new THREE.CylinderGeometry(b.hip * 0.55, b.hip * 0.82, hips.y - k.y + 0.12, 22, 14, true)
    skirt.translate(0, (hips.y + k.y - 0.12) / 2 + 0.04, 0)
    add(skirt, 'hips', topCol as THREE.Color)
  }
  const g = mergeGeometries(parts)!
  g.computeBoundingSphere()
  return g
}

// ------------------------------------------------------------------ animation

type Pose = Partial<Record<BoneName, [number, number, number]>> & { lift?: number; fwd?: number }

/** keyframes of poses (degrees) → an AnimationClip; `lift` moves the hips up/down (m) */
function clip(name: string, dur: number, keys: [number, Pose][], hipY: number): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = []
  const times = keys.map(([t]) => t * dur)
  const q = new THREE.Quaternion(), e = new THREE.Euler()
  for (const bone of BONES) {
    if (!keys.some(([, p]) => p[bone])) continue
    const v: number[] = []
    for (const [, p] of keys) {
      const [x, y, z] = p[bone] ?? [0, 0, 0]
      q.setFromEuler(e.set(x * Math.PI / 180, y * Math.PI / 180, z * Math.PI / 180))
      v.push(q.x, q.y, q.z, q.w)
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, v))
  }
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, keys.flatMap(([, p]) => [0, hipY + (p.lift ?? 0), p.fwd ?? 0])))
  return new THREE.AnimationClip(name, dur, tracks)
}

/** arms hang slightly away from the body */
const ARMS: Pose = { armL: [0, 0, 8], armR: [0, 0, -8], foreL: [-8, 0, 0], foreR: [-8, 0, 0] }

function clipsFor(b: Body, hipY: number): Record<PersonClip, THREE.AnimationClip> {
  const st = b.stoop
  const stand: Pose = { ...ARMS, spine: [st, 0, 0], neck: [-st * 0.6, 0, 0] }
  const seat = 0.46 * (b.child ? 0.75 : 1)
  // sitting: hips at seat height, thighs forward, shins down
  const drop = seat - hipY + 0.06
  const sitBase: Pose = { lift: drop, fwd: -0.05, thighL: [-88, 0, -4], thighR: [-88, 0, 4], shinL: [86, 0, 0], shinR: [86, 0, 0], armL: [-28, 0, 10], armR: [-28, 0, -10], foreL: [-40, 0, 0], foreR: [-40, 0, 0] }
  const g = (p: Pose, more: Pose): Pose => ({ ...p, ...more })
  return {
    stand: clip('stand', 4, [[0, stand], [0.5, g(stand, { chest: [-1.5 + st * 0.2, 0, 0] })], [1, stand]], hipY),
    idle: clip('idle', 5, [
      [0, g(stand, { hips: [0, 0, 2], spine: [st, 0, -2], head: [0, -15, 0] })],
      [0.5, g(stand, { hips: [0, 0, -2], spine: [st, 0, 2], head: [0, 18, 0], chest: [-1, 0, 0] })],
      [1, g(stand, { hips: [0, 0, 2], spine: [st, 0, -2], head: [0, -15, 0] })],
    ], hipY),
    walk: clip('walk', 1.05, [
      [0, g(stand, { thighL: [-24, 0, 0], shinL: [6, 0, 0], thighR: [18, 0, 0], shinR: [28, 0, 0], footR: [-14, 0, 0], armL: [22, 0, 8], armR: [-24, 0, -8], foreL: [-12, 0, 0], foreR: [-28, 0, 0], lift: -0.02, spine: [st + 3, 0, 0], hips: [0, 6, 0] })],
      [0.25, g(stand, { thighL: [-4, 0, 0], shinL: [10, 0, 0], thighR: [-6, 0, 0], shinR: [55, 0, 0], armL: [4, 0, 8], armR: [-4, 0, -8], lift: 0.015, spine: [st + 3, 0, 0] })],
      [0.5, g(stand, { thighR: [-24, 0, 0], shinR: [6, 0, 0], thighL: [18, 0, 0], shinL: [28, 0, 0], footL: [-14, 0, 0], armR: [22, 0, -8], armL: [-24, 0, 8], foreR: [-12, 0, 0], foreL: [-28, 0, 0], lift: -0.02, spine: [st + 3, 0, 0], hips: [0, -6, 0] })],
      [0.75, g(stand, { thighR: [-4, 0, 0], shinR: [10, 0, 0], thighL: [-6, 0, 0], shinL: [55, 0, 0], armR: [4, 0, -8], armL: [-4, 0, 8], lift: 0.015, spine: [st + 3, 0, 0] })],
      [1, g(stand, { thighL: [-24, 0, 0], shinL: [6, 0, 0], thighR: [18, 0, 0], shinR: [28, 0, 0], footR: [-14, 0, 0], armL: [22, 0, 8], armR: [-24, 0, -8], foreL: [-12, 0, 0], foreR: [-28, 0, 0], lift: -0.02, spine: [st + 3, 0, 0], hips: [0, 6, 0] })],
    ], hipY),
    sit: clip('sit', 4, [[0, sitBase], [0.5, g(sitBase, { chest: [-2, 0, 0], head: [4, 8, 0] })], [1, sitBase]], hipY),
    relax: clip('relax', 6, [
      [0, g(sitBase, { spine: [-16, 0, 0], chest: [-5, 0, 0], head: [8, 0, 0], armL: [-12, 0, 24], armR: [-12, 0, -24], foreL: [-35, 0, 0], foreR: [-35, 0, 0], thighL: [-80, 0, -8], thighR: [-80, 0, 8], shinL: [55, 0, 0], shinR: [62, 0, 0] })],
      [0.5, g(sitBase, { spine: [-18, 0, 0], chest: [-6, 0, 0], head: [10, 12, 0], armL: [-12, 0, 24], armR: [-12, 0, -24], foreL: [-35, 0, 0], foreR: [-35, 0, 0], thighL: [-80, 0, -8], thighR: [-80, 0, 8], shinL: [55, 0, 0], shinR: [62, 0, 0] })],
      [1, g(sitBase, { spine: [-16, 0, 0], chest: [-5, 0, 0], head: [8, 0, 0], armL: [-12, 0, 24], armR: [-12, 0, -24], foreL: [-35, 0, 0], foreR: [-35, 0, 0], thighL: [-80, 0, -8], thighR: [-80, 0, 8], shinL: [55, 0, 0], shinR: [62, 0, 0] })],
    ], hipY),
    talk: clip('talk', 3, [
      [0, g(stand, { armR: [-30, 0, -14], foreR: [-70, 20, 0], armL: [-10, 0, 10], foreL: [-30, 0, 0], head: [0, 8, 0] })],
      [0.25, g(stand, { armR: [-38, 0, -20], foreR: [-85, 35, 0], armL: [-14, 0, 12], foreL: [-45, 0, 0], head: [4, -4, 0] })],
      [0.5, g(stand, { armR: [-26, 0, -10], foreR: [-60, 10, 0], armL: [-30, 0, 16], foreL: [-75, -25, 0], head: [-2, 6, 0] })],
      [0.75, g(stand, { armR: [-34, 0, -18], foreR: [-80, 25, 0], armL: [-18, 0, 12], foreL: [-50, 0, 0], head: [5, -6, 0] })],
      [1, g(stand, { armR: [-30, 0, -14], foreR: [-70, 20, 0], armL: [-10, 0, 10], foreL: [-30, 0, 0], head: [0, 8, 0] })],
    ], hipY),
    wave: clip('wave', 1.6, [
      [0, g(stand, { armR: [0, 0, -150], foreR: [0, 0, -25], head: [0, -6, 0] })],
      [0.25, g(stand, { armR: [0, 0, -150], foreR: [0, 0, 20], head: [0, -6, 0] })],
      [0.5, g(stand, { armR: [0, 0, -150], foreR: [0, 0, -25], head: [0, -6, 0] })],
      [0.75, g(stand, { armR: [0, 0, -150], foreR: [0, 0, 20], head: [0, -6, 0] })],
      [1, g(stand, { armR: [0, 0, -150], foreR: [0, 0, -25], head: [0, -6, 0] })],
    ], hipY),
  }
}

// ------------------------------------------------------------------ a person

const geoCache = new Map<string, { geo: THREE.BufferGeometry; clips: Record<PersonClip, THREE.AnimationClip>; b: Body }>()
let skinMat: THREE.MeshStandardMaterial | null = null

export interface Person {
  root: THREE.Group
  mesh: THREE.SkinnedMesh
  mixer: THREE.AnimationMixer
  clip: PersonClip
  /** walking: distance covered along the facing, m (the walker paces back and forth) */
  stride: number
  height: number
  play(clip: PersonClip, speed: number): void
}

/** A rigged, animated person with its own skeleton (shared body geometry per look). */
export function makePerson(asset: string, look: Look, clipName: PersonClip, speed: number): Person {
  const b = bodyOf(asset, look.build)
  const key = `${asset}|${JSON.stringify(look)}`
  let c = geoCache.get(key)
  const rig = makeRig(b)
  if (!c) {
    const geo = bodyGeometry(b, look, rig)
    c = { geo, clips: clipsFor(b, rig.hipY), b }
    geoCache.set(key, c)
  }
  skinMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })
  const mesh = new THREE.SkinnedMesh(c.geo, skinMat)
  mesh.add(rig.bones.hips)
  mesh.bind(new THREE.Skeleton(rig.list))
  mesh.castShadow = true
  mesh.receiveShadow = true
  // skinned bounds move with the pose: cull by the root instead
  mesh.frustumCulled = false
  mesh.name = 'person'
  const root = new THREE.Group()
  root.add(mesh)
  const mixer = new THREE.AnimationMixer(mesh)
  const clips = c.clips
  const person: Person = {
    root, mesh, mixer, clip: clipName, stride: 0, height: b.height,
    play(name, sp) {
      mixer.stopAllAction()
      const a = mixer.clipAction(clips[name] ?? clips.stand)
      a.timeScale = sp
      a.play()
      person.clip = name
      mixer.update(0.01)
    },
  }
  person.play(clipName, speed)
  return person
}

export function disposePeople() {
  for (const c of geoCache.values()) c.geo.dispose()
  geoCache.clear()
  skinMat?.dispose()
  skinMat = null
}
