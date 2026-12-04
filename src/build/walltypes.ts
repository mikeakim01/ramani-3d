/**
 * Wall build-ups: what a wall is made of, layer by layer, from outside (or the a→b left
 * face) to inside. The total sets the wall's thickness; the layers drive the bill of
 * quantities (blocks, mortar, plaster, render, paint).
 *
 * The list follows common Tanzanian practice: sandcrete hollow blocks in 4", 6" and 8"
 * (100, 150, 200 mm) with cement-sand plaster, burnt clay bricks, coral/stone walling, and
 * gypsum board partitions. A wall with no build-up chosen gets the nearest one by thickness.
 */
import type { Wall } from '../types'

export type LayerMaterial = 'block100' | 'block150' | 'block200' | 'brick' | 'stone' | 'board' | 'stud' | 'plaster' | 'render' | 'tiles'

export interface WallLayer { material: LayerMaterial; t: number; name: string }

export interface WallType {
  id: string
  name: string
  /** a few words for chips and lists */
  short: string
  external: boolean
  layers: WallLayer[]
}

const plaster = (name = 'Cement-sand plaster'): WallLayer => ({ material: 'plaster', t: 0.015, name })
const render = (): WallLayer => ({ material: 'render', t: 0.015, name: 'Cement-sand render' })

export const WALL_TYPES: WallType[] = [
  { id: 'blk200-ext', short: '8" block, external', name: 'External: 200 mm (8") sandcrete block, rendered outside, plastered inside', external: true, layers: [render(), { material: 'block200', t: 0.2, name: '200 mm hollow sandcrete block' }, plaster()] },
  { id: 'blk150-ext', short: '6" block, external', name: 'External: 150 mm (6") sandcrete block, rendered outside, plastered inside', external: true, layers: [render(), { material: 'block150', t: 0.15, name: '150 mm hollow sandcrete block' }, plaster()] },
  { id: 'brick230', short: 'Burnt brick', name: 'Burnt clay brick 230 mm (one brick), plastered both sides', external: true, layers: [render(), { material: 'brick', t: 0.23, name: '230 mm burnt clay brick' }, plaster()] },
  { id: 'stone300', short: 'Stone', name: 'Stone walling 300 mm, pointed outside, plastered inside', external: true, layers: [{ material: 'stone', t: 0.3, name: '300 mm dressed stone' }, plaster()] },
  { id: 'blk150-int', short: '6" block, internal', name: 'Internal: 150 mm (6") sandcrete block, plastered both sides', external: false, layers: [plaster(), { material: 'block150', t: 0.15, name: '150 mm hollow sandcrete block' }, plaster()] },
  { id: 'blk100-int', short: '4" block, internal', name: 'Internal: 100 mm (4") sandcrete block, plastered both sides', external: false, layers: [plaster(), { material: 'block100', t: 0.1, name: '100 mm sandcrete block' }, plaster()] },
  { id: 'wet150-int', short: '6" block, tiled', name: 'Wet room: 150 mm (6") block, plastered, ceramic wall tiles one side', external: false, layers: [plaster(), { material: 'block150', t: 0.15, name: '150 mm hollow sandcrete block' }, plaster('Cement-sand backing'), { material: 'tiles', t: 0.01, name: 'Ceramic wall tiles' }] },
  { id: 'gypsum100', short: 'Gypsum partition', name: 'Gypsum board partition: 12.5 mm boards on 75 mm steel studs', external: false, layers: [{ material: 'board', t: 0.0125, name: '12.5 mm gypsum board' }, { material: 'stud', t: 0.075, name: '75 mm steel studs at 600 mm' }, { material: 'board', t: 0.0125, name: '12.5 mm gypsum board' }] },
]

export const thicknessOf = (t: WallType) => Math.round(t.layers.reduce((s, l) => s + l.t, 0) * 1000) / 1000

export const wallTypeById = (id: string | undefined) => WALL_TYPES.find((t) => t.id === id)

/**
 * The build-up of a wall: the one chosen, else the nearest by thickness (outside walls
 * prefer an external type, inside walls an internal one).
 */
export function wallType(w: Wall, external?: boolean): WallType {
  const chosen = wallTypeById(w.kind)
  if (chosen) return chosen
  const pool = external === undefined ? WALL_TYPES : WALL_TYPES.filter((t) => t.external === external)
  return [...pool].sort((a, b) => Math.abs(thicknessOf(a) - w.t) - Math.abs(thicknessOf(b) - w.t))[0]
}

/** the structural core layer (blocks, bricks, stone, studs) */
export const coreOf = (t: WallType) => t.layers.find((l) => ['block100', 'block150', 'block200', 'brick', 'stone', 'stud'].includes(l.material))!
