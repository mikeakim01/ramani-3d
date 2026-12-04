/**
 * Environment presets: a full, editable garden laid out around the building — street,
 * driveway, path to the door, boundary, trees, beds, patio, pool, lights, people and
 * neighbours — styled per preset. Layout works in "street axes": u runs along the street,
 * v runs from the street (negative) to the back of the plot (positive), centred on the
 * building, so the same preset fits any plan and any entrance side.
 *
 * Custom presets are saved the same way (in street axes), so they can be applied to a
 * different building too.
 */
import type { RoofStyle } from '../roof'
import { groundIndex } from './catalog'
import {
  addNeighbour, emptyEnvironment, envId, paintRect, shapeTerrain,
  type EnvLine, type EnvObject, type Environment, type LineKind, type Neighbour, type PlantingZone, type Rect, type Slot, type TimeOfDay,
} from './model'

export interface PresetDef {
  id: string
  name: string
  blurb: string
  time: TimeOfDay
  base: string
  boundary: { kind: LineKind; material: string; height: number }
  driveway: string
  path: string
  street: string[]
  front: string[]
  corner: string[]
  side: string[]
  shrubs: string
  flowers: string
  beds: string
  patio: string | null
  pool: boolean
  extras: string[]
  neighbours: { style: string; roof: RoofStyle; colour: string; roofColour: string }[]
  people: boolean
}

export const PRESETS: PresetDef[] = [
  {
    id: 'tropical', name: 'Tropical', blurb: 'Palms, bougainvillea, a pool and a white boundary wall.', time: 'afternoon', base: 'grass.tropical',
    boundary: { kind: 'wall', material: 'render.white', height: 2.2 }, driveway: 'concrete', path: 'paving',
    street: ['tree.palm'], front: ['tree.coconut', 'plant.bird'], corner: ['tree.coconut', 'tree.palm'], side: ['tree.banana', 'tree.shade'],
    shrubs: 'plant.bougainvillea', flowers: 'plant.bird', beds: 'plant.flowers', patio: 'ground.paving', pool: true,
    extras: ['outdoor.table', 'outdoor.lounger', 'outdoor.lounger', 'light.bollard'],
    neighbours: [
      { style: 'modern', roof: 'flat', colour: '#efe9dd', roofColour: '#6b6b6b' },
      { style: 'bungalow', roof: 'hip', colour: '#e3cfa6', roofColour: '#8a3b2a' },
      { style: 'traditional', roof: 'hip', colour: '#f1ece2', roofColour: '#5d6b4a' },
    ], people: true,
  },
  {
    id: 'mediterranean', name: 'Mediterranean', blurb: 'Cypress and orange trees, gravel, terracotta pots, sand-coloured walls.', time: 'midday', base: 'grass.dry',
    boundary: { kind: 'wall', material: 'render.sand', height: 1.8 }, driveway: 'gravel', path: 'gravel',
    street: ['tree.cypress'], front: ['tree.citrus', 'plant.pot'], corner: ['tree.cypress', 'tree.cypress'], side: ['tree.citrus', 'tree.citrus'],
    shrubs: 'plant.boxwood', flowers: 'plant.agave', beds: 'plant.flowerbed', patio: 'ground.paving', pool: true,
    extras: ['outdoor.pergola', 'outdoor.table', 'outdoor.fountain', 'plant.pot'],
    neighbours: [
      { style: 'traditional', roof: 'hip', colour: '#e6d3b0', roofColour: '#b5643c' },
      { style: 'traditional', roof: 'gable', colour: '#efe4cc', roofColour: '#b5643c' },
      { style: 'villa', roof: 'hip', colour: '#f2ebdc', roofColour: '#a85a36' },
    ], people: true,
  },
  {
    id: 'japanese', name: 'Japanese', blurb: 'Maples, bamboo, stones, a lantern, stepping stones and raked gravel.', time: 'morning', base: 'grass.cover',
    boundary: { kind: 'fence', material: 'wood.dark', height: 1.8 }, driveway: 'gravel', path: 'stepping',
    street: ['tree.maple'], front: ['tree.maple', 'outdoor.lantern'], corner: ['plant.bamboo', 'tree.maple'], side: ['plant.bamboo', 'tree.cypress'],
    shrubs: 'plant.boxwood', flowers: 'plant.grasses', beds: 'plant.boxwood', patio: 'ground.gravel', pool: false,
    extras: ['outdoor.stones', 'outdoor.stones', 'outdoor.lantern', 'outdoor.bench'],
    neighbours: [
      { style: 'modern', roof: 'gable', colour: '#ece7dc', roofColour: '#3a3a3a' },
      { style: 'traditional', roof: 'hip', colour: '#d9cdb8', roofColour: '#2f2f2f' },
      { style: 'modern', roof: 'flat', colour: '#e3ddd2', roofColour: '#3a3a3a' },
    ], people: true,
  },
  {
    id: 'suburban', name: 'Suburban', blurb: 'A lawn, shade trees, hedges and a picket fence.', time: 'afternoon', base: 'grass.short',
    boundary: { kind: 'fence', material: 'metal.white', height: 1.2 }, driveway: 'asphalt', path: 'concrete',
    street: ['tree.shade'], front: ['tree.shade', 'plant.shrub'], corner: ['tree.shade', 'tree.citrus'], side: ['plant.hedge', 'tree.shade'],
    shrubs: 'plant.shrub', flowers: 'plant.flowers', beds: 'plant.flowerbed', patio: 'ground.concrete', pool: false,
    extras: ['outdoor.table', 'outdoor.bench', 'light.post'],
    neighbours: [
      { style: 'traditional', roof: 'gable', colour: '#e8e0d0', roofColour: '#4a4a4a' },
      { style: 'traditional', roof: 'hip', colour: '#d6dde3', roofColour: '#4a4a4a' },
      { style: 'bungalow', roof: 'hip', colour: '#efe6d2', roofColour: '#6b3b2a' },
    ], people: true,
  },
  {
    id: 'luxury', name: 'Contemporary luxury', blurb: 'A long pool, loungers, palms, a flame tree, stone walls and uplighting.', time: 'sunset', base: 'grass.dense',
    boundary: { kind: 'wall', material: 'stone.light', height: 2.4 }, driveway: 'paving', path: 'paving',
    street: ['tree.palm'], front: ['tree.flame', 'plant.grasses'], corner: ['tree.palm', 'tree.palm'], side: ['tree.flame', 'tree.palm'],
    shrubs: 'plant.boxwood', flowers: 'plant.grasses', beds: 'plant.flowerbed', patio: 'ground.paving', pool: true,
    extras: ['outdoor.lounger', 'outdoor.lounger', 'outdoor.lounger', 'outdoor.pergola', 'outdoor.table', 'light.spot', 'light.spot', 'light.bollard'],
    neighbours: [
      { style: 'villa', roof: 'flat', colour: '#f3f0ea', roofColour: '#4a4a4a' },
      { style: 'modern', roof: 'flat', colour: '#d9d4cb', roofColour: '#3a3a3a' },
      { style: 'villa', roof: 'flat', colour: '#ebe6dc', roofColour: '#4a4a4a' },
    ], people: true,
  },
  {
    id: 'minimalist', name: 'Minimalist', blurb: 'Gravel, concrete, ornamental grasses and a few sculptural plants.', time: 'midday', base: 'ground.gravel',
    boundary: { kind: 'wall', material: 'concrete', height: 2.0 }, driveway: 'concrete', path: 'concrete',
    street: ['tree.cypress'], front: ['plant.agave', 'plant.grasses'], corner: ['tree.acacia', 'plant.grasses'], side: ['plant.agave', 'plant.grasses'],
    shrubs: 'plant.grasses', flowers: 'plant.agave', beds: 'plant.grasses', patio: 'ground.concrete', pool: false,
    extras: ['outdoor.planter', 'outdoor.bench'],
    neighbours: [
      { style: 'modern', roof: 'flat', colour: '#e9e7e2', roofColour: '#555555' },
      { style: 'modern', roof: 'flat', colour: '#cfcbc3', roofColour: '#555555' },
      { style: 'villa', roof: 'flat', colour: '#f0eee9', roofColour: '#555555' },
    ], people: true,
  },
]

export const presetById = (id: string) => PRESETS.find((p) => p.id === id)

/** the entrance door (plan point on the wall, outward unit normal), if the plan has one */
export interface Entry { x: number; y: number; out: { x: number; y: number } }

/** snap a direction to the nearest plan axis (gardens are laid out square to the street) */
const snap = (v: { x: number; y: number }) => (Math.abs(v.x) > Math.abs(v.y) ? { x: Math.sign(v.x) || 1, y: 0 } : { x: 0, y: Math.sign(v.y) || 1 })

/** street axes for a building and street direction */
export function frame(b: Rect, front: { x: number; y: number }) {
  const f = snap(front)
  const a = { x: -f.y, y: f.x }
  const back = { x: -f.x, y: -f.y }
  const c = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }
  const hu = Math.abs(a.x) * (b.x1 - b.x0) / 2 + Math.abs(a.y) * (b.y1 - b.y0) / 2
  const hv = Math.abs(back.x) * (b.x1 - b.x0) / 2 + Math.abs(back.y) * (b.y1 - b.y0) / 2
  return {
    f, a, back, c, hu, hv,
    /** (u, v) → plan */
    P: (u: number, v: number) => ({ x: c.x + a.x * u + back.x * v, y: c.y + a.y * u + back.y * v }),
    /** plan → (u, v) */
    UV: (x: number, y: number) => ({ u: (x - c.x) * a.x + (y - c.y) * a.y, v: (x - c.x) * back.x + (y - c.y) * back.y }),
    /** a rotation facing the direction (du, dv) in street axes */
    face: (du: number, dv: number) => { const dx = a.x * du + back.x * dv, dy = a.y * du + back.y * dv; return Math.atan2(dx, dy) },
    /** rotation that lays an object's width along the street */
    along: Math.atan2(-a.y, a.x),
    rect: (u0: number, v0: number, u1: number, v1: number): Rect => {
      const p = [{ u: u0, v: v0 }, { u: u1, v: v1 }].map(({ u, v }) => ({ x: c.x + a.x * u + back.x * v, y: c.y + a.y * u + back.y * v }))
      return { x0: Math.min(p[0].x, p[1].x), y0: Math.min(p[0].y, p[1].y), x1: Math.max(p[0].x, p[1].x), y1: Math.max(p[0].y, p[1].y) }
    },
  }
}

const obj = (asset: string, category: EnvObject['category'], name: string, p: { x: number; y: number }, rot = 0, extra: Partial<EnvObject> = {}): EnvObject => ({
  id: envId('o'), asset, category, name, x: p.x, y: p.y, lift: 0, rot, scale: [1, 1, 1], material: null, visible: true, ...extra,
})
const catOf = (asset: string): EnvObject['category'] => (asset.startsWith('tree.') ? 'tree' : asset.startsWith('plant.') ? 'plant' : asset.startsWith('light.') || asset === 'outdoor.lantern' ? 'light' : asset.startsWith('person.') ? 'person' : asset.startsWith('storage.') ? 'furniture' : 'outdoor')
const NAMES: Record<string, string> = {}
const nameOf = (asset: string) => NAMES[asset] ?? asset.split('.')[1].replace(/^\w/, (c) => c.toUpperCase())

/**
 * A complete environment for the preset. `b` is the building's wall box; `entry` the main
 * door (sets the street side and the path). Replaces whatever was there.
 */
export function buildPreset(id: string, b: Rect, entry: Entry | null, keep: Rect | null, prev?: Environment): Environment {
  const pre = presetById(id) ?? PRESETS[0]
  const F = frame(b, entry ? entry.out : prev?.settings.front ?? { x: 0, y: 1 })
  const e = emptyEnvironment(b, F.f)
  // keep the person's display choices
  if (prev) e.settings = { ...e.settings, quality: prev.settings.quality, animatePeople: prev.settings.animatePeople, denseGrass: prev.settings.denseGrass, sky: prev.settings.sky }
  e.settings.preset = pre.id
  e.settings.time = pre.time
  const side = Math.max(5, F.hu * 0.45), front = 9, back = pre.pool ? 15 : 11
  const Pu = F.hu + side, vF = -F.hv - front, vB = F.hv + back
  e.settings.plot = F.rect(-Pu, vF, Pu, vB)
  e.terrain.base = pre.base
  e.terrain.slopeDir = Math.atan2(F.f.y, F.f.x)
  if (keep) e.terrain = shapeTerrain(e.terrain, keep)

  // where the door is, in street axes
  const door = entry ? F.UV(entry.x + entry.out.x * 0.9, entry.y + entry.out.y * 0.9) : { u: -F.hu * 0.25, v: -F.hv - 0.9 }
  const onFront = door.v < -F.hv + 0.5
  const uGate = Math.max(-Pu + 3, Math.min(Pu - 7, door.u))
  const uDrive = Math.min(Pu - 2.4, Math.max(uGate + 3.4, F.hu - 1.6))
  const vRoad = vF - 7.5

  const L = (kind: LineKind, name: string, pts: [number, number][], width: number, height: number, material: string): EnvLine =>
    ({ id: envId('l'), kind, name, points: pts.map(([u, v]) => F.P(u, v)), width, height, material, visible: true })
  const S = e.terrain.size * 0.48
  // the street runs on to the horizon
  e.lines.push(L('road', 'Street', [[-S * 4, vRoad], [S * 4, vRoad]], 6.5, 0, 'asphalt'))
  e.lines.push(L('path', 'Pavement', [[-S * 4, vRoad + 4.6], [S * 4, vRoad + 4.6]], 1.8, 0, 'paving'))
  e.lines.push(L('driveway', 'Driveway', [[uDrive, vRoad + 3.3], [uDrive, -F.hv - 0.4]], 3.2, 0, pre.driveway))
  const pathPts: [number, number][] = onFront ? [[door.u, door.v], [uGate, vF - 0.2], [uGate, vRoad + 3.8]] : [[door.u, door.v], [door.u + Math.sign(door.u || 1) * 0, vF + 1.5], [uGate, vF - 0.2], [uGate, vRoad + 3.8]]
  e.lines.push(L('path', 'Path to the door', pathPts, pre.path === 'stepping' ? 0.9 : 1.2, 0, pre.path))
  // boundary round the plot, open at the gate and the driveway
  const bd = pre.boundary
  const g1 = uGate - 1.0, g2 = uDrive + 1.9
  e.lines.push(L(bd.kind, bd.kind === 'wall' ? 'Boundary wall' : bd.kind === 'fence' ? 'Fence' : 'Hedge', [[g2, vF], [Pu, vF], [Pu, vB], [-Pu, vB], [-Pu, vF], [g1, vF]], bd.kind === 'wall' ? 0.2 : 0.06, bd.height, bd.material))
  if (uDrive - 1.9 - (uGate + 1.0) > 0.8) e.lines.push(L(bd.kind, 'Boundary (gate to drive)', [[uGate + 1.0, vF], [uDrive - 1.9, vF]], bd.kind === 'wall' ? 0.2 : 0.06, bd.kind === 'wall' ? Math.min(1.2, bd.height) : bd.height, bd.material))

  // street trees and lamps along the verge
  for (let u = -S + 6, k = 0; u < S - 4; u += 11, k++) {
    const p = F.P(u, vRoad + 6.2)
    if (Math.abs(u - uDrive) < 3 || Math.abs(u - uGate) < 2) continue
    if (k % 2 === 0) e.objects.push(obj(pre.street[0], 'tree', nameOf(pre.street[0]), p, k))
    else e.objects.push(obj('light.post', 'light', 'Lamp post', F.P(u, vRoad + 3.9)))
  }
  // trees in the plot corners and sides
  const tree = (asset: string, u: number, v: number, r = 0) => e.objects.push(obj(asset, catOf(asset), nameOf(asset), F.P(u, v), r))
  tree(pre.corner[0], -Pu + 2.6, vB - 2.6, 1)
  tree(pre.corner[1], Pu - 2.6, vB - 2.6, 2)
  tree(pre.front[0], -Pu + 2.6, vF + 2.8, 3)
  if (pre.front[1]) tree(pre.front[1], (uGate + -Pu) / 2, vF + 2.2, 4)
  if (side >= 4.5) { tree(pre.side[0], -Pu + 2.2, 0, 5); tree(pre.side[1], Pu - 2.2, F.hv * 0.2 + 1.5, 6) }
  if (pre.id === 'luxury') for (const o of e.objects.filter((x) => x.category === 'tree' && Math.abs(F.UV(x.x, x.y).v) < 30)) e.objects.push(obj('light.spot', 'light', 'Tree uplight', { x: o.x + 0.9, y: o.y + 0.4 }))

  // beds along the front of the house, either side of the path
  const bedV = -F.hv - 1.15
  const zone = (u0: number, u1: number, asset: string, name: string) => {
    if (u1 - u0 < 1.2) return
    const p = F.P((u0 + u1) / 2, bedV)
    const z: PlantingZone = { id: envId('z'), name, x: p.x, y: p.y, w: u1 - u0, h: 1.0, rot: -F.along, asset, spacing: asset === 'plant.flowers' || asset === 'plant.grasses' ? 0.7 : 1.1, visible: true }
    // zones are laid out in plan axes: width along x when the street runs along x
    if (Math.abs(F.a.x) < 0.5) { z.w = 1.0; z.h = u1 - u0; z.rot = 0 } else z.rot = 0
    e.zones.push(z)
  }
  zone(-F.hu + 0.3, door.u - 1.2, pre.shrubs, 'Front bed (left)')
  zone(door.u + 1.2, uDrive - 2.2, pre.flowers, 'Front bed (right)')
  if (pre.beds === 'plant.flowerbed') e.objects.push(obj('plant.flowerbed', 'plant', 'Flower bed', F.P(-Pu + 3, vF + 6.5), F.along))
  for (const s of [-1, 1]) e.objects.push(obj(pre.flowers, catOf(pre.flowers), nameOf(pre.flowers), F.P(door.u + s * 1.3, door.v - 0.9)))

  // the back garden: patio, table, pool and loungers
  if (pre.patio) e.terrain = paintRect(e.terrain, F.rect(-F.hu * 0.6, F.hv + 0.2, F.hu * 0.6, F.hv + 4.2), groundIndex(pre.patio))
  const along = F.along
  let extras = [...pre.extras]
  const take = (a: string) => { const i = extras.indexOf(a); if (i < 0) return false; extras.splice(i, 1); return true }
  if (take('outdoor.pergola')) { e.objects.push(obj('outdoor.pergola', 'outdoor', 'Pergola', F.P(-F.hu * 0.3, F.hv + 2.4), along)) }
  if (take('outdoor.table')) e.objects.push(obj('outdoor.table', 'outdoor', 'Table and chairs', F.P(-F.hu * 0.3, F.hv + 2.4), along))
  if (pre.pool) {
    const pv = F.hv + 4.2 + 3.6
    e.objects.push(obj('outdoor.pool', 'outdoor', 'Swimming pool', F.P(F.hu * 0.2, pv), along, pre.id === 'luxury' ? { scale: [1.35, 1, 1] } : {}))
    let k = 0
    while (take('outdoor.lounger')) e.objects.push(obj('outdoor.lounger', 'outdoor', 'Sun lounger', F.P(F.hu * 0.2 - 3 + k++ * 1.4, pv + 3.4), F.face(0, -1)))
  }
  if (take('outdoor.fountain')) e.objects.push(obj('outdoor.fountain', 'outdoor', 'Fountain', F.P((uGate - Pu) / 2 + 1, vF + 5.5)))
  while (take('outdoor.stones')) e.objects.push(obj('outdoor.stones', 'outdoor', 'Decorative stones', F.P(-Pu + 3.5 + extras.length * 3, vB - 5), extras.length))
  if (pre.id === 'japanese') e.terrain = paintRect(e.terrain, F.rect(-Pu + 1.5, F.hv + 4.6, 0, vB - 1.5), groundIndex('ground.gravel'))
  while (take('outdoor.lantern')) e.objects.push(obj('outdoor.lantern', 'light', 'Stone lantern', F.P(-Pu + 2.4, vB - 5.2)))
  while (take('outdoor.bench')) e.objects.push(obj('outdoor.bench', 'outdoor', 'Garden bench', F.P(Pu - 1.6, F.hv + 6), F.face(-1, 0)))
  while (take('outdoor.planter')) e.objects.push(obj('outdoor.planter', 'outdoor', 'Raised planter', F.P(-F.hu * 0.4, F.hv + 5), along))
  while (take('plant.pot')) e.objects.push(obj('plant.pot', 'plant', 'Potted plant', F.P(door.u - 1.9, door.v + 0.2)))
  while (take('light.post')) e.objects.push(obj('light.post', 'light', 'Lamp post', F.P(uDrive + 1.9, vF + 0.6)))
  while (take('light.spot')) void 0
  if (take('light.bollard')) {
    // bollards either side of the path
    for (let k = 0; k < pathPts.length - 1; k++) {
      const [u0, v0] = pathPts[k], [u1, v1] = pathPts[k + 1]
      const len = Math.hypot(u1 - u0, v1 - v0)
      for (let s = 1.5; s < len - 0.5; s += 3) {
        const u = u0 + ((u1 - u0) * s) / len, v = v0 + ((v1 - v0) * s) / len
        const nu = -(v1 - v0) / len, nv = (u1 - u0) / len
        e.objects.push(obj('light.bollard', 'light', 'Path light', F.P(u + nu * 0.9, v + nv * 0.9)))
      }
    }
  }
  extras = []

  // people: two talking near the door, one walking in the garden, one on a bench or lounger
  if (pre.people) {
    const pp = (asset: string, u: number, v: number, du: number, dv: number, clip: string, name: string, look: Record<string, string | number> = {}) =>
      e.objects.push(obj(asset, 'person', name, F.P(u, v), F.face(du, dv), { anim: { clip, speed: 1 }, look }))
    pp('person.woman', uGate + 0.7, vF + 3.2, -1, 0, 'talk', 'Woman talking')
    pp('person.man', uGate - 0.7, vF + 3.2, 1, 0, 'idle', 'Man listening')
    pp('person.boy', -F.hu * 0.1, F.hv + 6.2 + (pre.pool ? 5 : 0), 1, 0, 'walk', 'Boy walking')
    if (pre.pool) pp('person.girl', F.hu * 0.2 + 4.2, F.hv + 4.2 + 3.6 + 3.2, -1, 0, 'wave', 'Girl waving')
    const bench = e.objects.find((o) => o.asset === 'outdoor.bench')
    if (bench) e.objects.push({ ...obj('person.elder', 'person', 'Man on the bench', { x: bench.x, y: bench.y }, bench.rot, { anim: { clip: 'sit', speed: 1 } }) })
    else if (e.objects.some((o) => o.asset === 'outdoor.table')) {
      const t = e.objects.find((o) => o.asset === 'outdoor.table')!
      const tu = F.UV(t.x, t.y)
      e.objects.push(obj('person.woman', 'person', 'Woman relaxing', F.P(tu.u + 0.64, tu.v + 0.64), F.face(-1, -1), { anim: { clip: 'relax', speed: 1 } }))
    }
  }
  // three neighbours, styled for the preset
  pre.neighbours.forEach((n, i) => {
    const r = addNeighbour(e, n.style, (['left', 'right', 'behind'] as Slot[])[i])
    if (r.neighbour) Object.assign(r.neighbour, { roof: n.roof, colour: n.colour, roofColour: n.roofColour, distance: 3 } satisfies Partial<Neighbour>)
  })
  return e
}

// ------------------------------------------------------------------ custom presets

export interface SavedPreset { name: string; savedAt: number; data: unknown }
const KEY = 'ramani3d.envPresets'

/** store the current environment in street axes, so it fits any building */
export function toSaved(e: Environment, b: Rect, name: string): SavedPreset {
  const F = frame(b, e.settings.front)
  const loc = (p: { x: number; y: number }) => F.UV(p.x, p.y)
  return {
    name, savedAt: Date.now(),
    data: {
      settings: { time: e.settings.time, base: e.terrain.base },
      objects: e.objects.map((o) => ({ ...o, ...loc(o), rot: o.rot - F.along })),
      lines: e.lines.map((l) => ({ ...l, points: l.points.map(loc) })),
      zones: e.zones.map((z) => ({ ...z, ...loc(z) })),
      neighbours: e.neighbours,
      plot: [F.UV(e.settings.plot.x0, e.settings.plot.y0), F.UV(e.settings.plot.x1, e.settings.plot.y1)],
    },
  }
}

/** a saved preset placed around this building (new ids) */
export function fromSaved(s: SavedPreset, b: Rect, entry: Entry | null, keep: Rect | null, prev?: Environment): Environment {
  const d = s.data as {
    settings: { time: TimeOfDay; base: string }
    objects: (EnvObject & { u: number; v: number })[]
    lines: (EnvLine & { points: { u: number; v: number }[] })[]
    zones: (PlantingZone & { u: number; v: number })[]
    neighbours: Neighbour[]
    plot: { u: number; v: number }[]
  }
  const F = frame(b, entry ? entry.out : prev?.settings.front ?? { x: 0, y: 1 })
  const e = emptyEnvironment(b, F.f)
  if (prev) e.settings = { ...e.settings, quality: prev.settings.quality, animatePeople: prev.settings.animatePeople, denseGrass: prev.settings.denseGrass, sky: prev.settings.sky }
  e.settings.preset = `custom:${s.name}`
  e.settings.time = d.settings.time
  e.terrain.base = d.settings.base
  if (keep) e.terrain = shapeTerrain(e.terrain, keep)
  const P = (q: { u: number; v: number }) => F.P(q.u, q.v)
  if (d.plot?.length === 2) {
    const a = P(d.plot[0]), c = P(d.plot[1])
    e.settings.plot = { x0: Math.min(a.x, c.x), y0: Math.min(a.y, c.y), x1: Math.max(a.x, c.x), y1: Math.max(a.y, c.y) }
  }
  e.objects = d.objects.map(({ u, v, ...o }) => ({ ...o, ...P({ u, v }), rot: o.rot + F.along, id: envId('o') }))
  e.lines = d.lines.map((l) => ({ ...l, id: envId('l'), points: l.points.map(P) }))
  e.zones = d.zones.map(({ u, v, ...z }) => ({ ...z, ...P({ u, v }), id: envId('z') }))
  e.neighbours = d.neighbours.slice(0, 3).map((n) => ({ ...n, id: envId('nb') }))
  return e
}

export function listSaved(): SavedPreset[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
export function saveCustom(p: SavedPreset): boolean {
  try {
    const list = listSaved().filter((x) => x.name !== p.name)
    list.push(p)
    localStorage.setItem(KEY, JSON.stringify(list))
    return true
  } catch { return false }
}
export function deleteCustom(name: string) {
  try { localStorage.setItem(KEY, JSON.stringify(listSaved().filter((x) => x.name !== name))) } catch { /* ignore */ }
}
