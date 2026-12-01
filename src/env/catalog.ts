/**
 * The environment asset library: what can be placed, with its size, materials and licence.
 *
 * Every built-in asset is generated in code by `builders.ts` / `people.ts` (original work,
 * MIT like the app), so nothing is downloaded and nothing is unlicensed. An asset with a
 * `file` is a GLB under /env/ that replaces the built-in look when present (for example
 * CC0 Quaternius people); its `source` and `licence` say where it came from.
 */
import type { EnvCategory } from './model'
import type { RoofStyle } from '../roof'

export type LibraryTab = 'people' | 'trees' | 'plants' | 'grass' | 'outdoor' | 'houses' | 'ground'

export interface AssetDef {
  id: string
  name: string
  tab: LibraryTab
  /** placed objects only: what kind of object it becomes */
  category?: EnvCategory
  /** sub-heading in the library */
  group: string
  /** typical size, m: width × depth × height */
  dims: [number, number, number]
  /** material ids this asset offers (first is the default) */
  materials: string[]
  /** GLB file under /env/, null = built in code */
  file: string | null
  source: string
  licence: string
  tags: string[]
  /** people: where they belong, and the animations they have */
  setting?: 'indoor' | 'outdoor' | 'both'
  clips?: string[]
}

const BUILT_IN = 'Ramani 3D, generated in code'
const MIT = 'MIT (same as the app)'

const a = (d: Omit<AssetDef, 'file' | 'source' | 'licence' | 'materials'> & Partial<Pick<AssetDef, 'materials'>>): AssetDef =>
  ({ file: null, source: BUILT_IN, licence: MIT, materials: [], ...d })

export const PERSON_CLIPS = ['stand', 'idle', 'walk', 'sit', 'relax', 'talk', 'wave'] as const
export type PersonClip = (typeof PERSON_CLIPS)[number]
export const CLIP_LABEL: Record<PersonClip, string> = {
  stand: 'Standing', idle: 'Idle (shifting weight)', walk: 'Walking', sit: 'Sitting', relax: 'Relaxing (seated, leaning back)', talk: 'Talking', wave: 'Waving',
}

export const ASSETS: AssetDef[] = [
  // people
  a({ id: 'person.man', name: 'Man', tab: 'people', category: 'person', group: 'Adults', dims: [0.5, 0.3, 1.76], setting: 'both', clips: [...PERSON_CLIPS], tags: ['male', 'adult', 'human', 'character'] }),
  a({ id: 'person.woman', name: 'Woman', tab: 'people', category: 'person', group: 'Adults', dims: [0.46, 0.28, 1.64], setting: 'both', clips: [...PERSON_CLIPS], tags: ['female', 'adult', 'human', 'character'] }),
  a({ id: 'person.elder', name: 'Older man', tab: 'people', category: 'person', group: 'Adults', dims: [0.5, 0.3, 1.7], setting: 'both', clips: [...PERSON_CLIPS], tags: ['male', 'elderly', 'adult', 'human'] }),
  a({ id: 'person.boy', name: 'Boy', tab: 'people', category: 'person', group: 'Children', dims: [0.36, 0.22, 1.25], setting: 'both', clips: [...PERSON_CLIPS], tags: ['child', 'kid', 'male', 'human'] }),
  a({ id: 'person.girl', name: 'Girl', tab: 'people', category: 'person', group: 'Children', dims: [0.34, 0.22, 1.2], setting: 'both', clips: [...PERSON_CLIPS], tags: ['child', 'kid', 'female', 'human'] }),

  // trees
  a({ id: 'tree.palm', name: 'Royal palm', tab: 'trees', category: 'tree', group: 'Palms', dims: [5, 5, 11], tags: ['palm', 'tropical'] }),
  a({ id: 'tree.coconut', name: 'Coconut palm', tab: 'trees', category: 'tree', group: 'Palms', dims: [6, 6, 9], tags: ['palm', 'coconut', 'tropical', 'beach'] }),
  a({ id: 'tree.shade', name: 'Mango (shade tree)', tab: 'trees', category: 'tree', group: 'Shade trees', dims: [8, 8, 8], tags: ['shade', 'mango', 'round'] }),
  a({ id: 'tree.acacia', name: 'Acacia', tab: 'trees', category: 'tree', group: 'Shade trees', dims: [9, 9, 7], tags: ['acacia', 'umbrella', 'savanna', 'african'] }),
  a({ id: 'tree.flame', name: 'Flame tree', tab: 'trees', category: 'tree', group: 'Decorative', dims: [8, 8, 7.5], tags: ['flamboyant', 'red', 'flowering', 'decorative'] }),
  a({ id: 'tree.cypress', name: 'Cypress', tab: 'trees', category: 'tree', group: 'Decorative', dims: [1.6, 1.6, 8], tags: ['columnar', 'mediterranean', 'italian', 'decorative'] }),
  a({ id: 'tree.maple', name: 'Japanese maple', tab: 'trees', category: 'tree', group: 'Decorative', dims: [4, 4, 4], tags: ['japanese', 'red', 'maple', 'decorative'] }),
  a({ id: 'tree.citrus', name: 'Orange tree', tab: 'trees', category: 'tree', group: 'Fruit trees', dims: [3.5, 3.5, 4], tags: ['fruit', 'orange', 'citrus', 'lemon'] }),
  a({ id: 'tree.banana', name: 'Banana plant', tab: 'trees', category: 'tree', group: 'Fruit trees', dims: [3, 3, 4], tags: ['fruit', 'banana', 'tropical'] }),

  // plants
  a({ id: 'plant.shrub', name: 'Round shrub', tab: 'plants', category: 'plant', group: 'Shrubs', dims: [1.4, 1.4, 1.1], materials: ['leaf.green', 'leaf.dark', 'leaf.lime'], tags: ['bush', 'shrub'] }),
  a({ id: 'plant.boxwood', name: 'Clipped ball', tab: 'plants', category: 'plant', group: 'Shrubs', dims: [0.8, 0.8, 0.8], materials: ['leaf.dark', 'leaf.green'], tags: ['topiary', 'boxwood', 'formal'] }),
  a({ id: 'plant.hedge', name: 'Hedge (2 m)', tab: 'plants', category: 'plant', group: 'Hedges', dims: [2, 0.7, 1.2], materials: ['leaf.dark', 'leaf.green'], tags: ['hedge', 'privacy'] }),
  a({ id: 'plant.bougainvillea', name: 'Bougainvillea', tab: 'plants', category: 'plant', group: 'Flowers', dims: [1.8, 1.8, 1.6], materials: ['flower.magenta', 'flower.orange', 'flower.white'], tags: ['flowers', 'tropical', 'pink', 'climber'] }),
  a({ id: 'plant.flowers', name: 'Flower clump', tab: 'plants', category: 'plant', group: 'Flowers', dims: [0.7, 0.7, 0.5], materials: ['flower.yellow', 'flower.red', 'flower.white', 'flower.magenta', 'flower.purple'], tags: ['flowers', 'colour'] }),
  a({ id: 'plant.flowerbed', name: 'Flower bed', tab: 'plants', category: 'plant', group: 'Flowers', dims: [2.4, 1.2, 0.55], materials: ['flower.mixed', 'flower.red', 'flower.yellow', 'flower.purple'], tags: ['bed', 'border', 'garden'] }),
  a({ id: 'plant.agave', name: 'Agave', tab: 'plants', category: 'plant', group: 'Ornamental', dims: [1.3, 1.3, 1], tags: ['succulent', 'dry', 'ornamental', 'minimal'] }),
  a({ id: 'plant.bird', name: 'Bird of paradise', tab: 'plants', category: 'plant', group: 'Ornamental', dims: [1.5, 1.5, 1.8], tags: ['strelitzia', 'tropical', 'ornamental'] }),
  a({ id: 'plant.grasses', name: 'Ornamental grass', tab: 'plants', category: 'plant', group: 'Ornamental', dims: [0.9, 0.9, 1], tags: ['grass', 'pampas', 'minimal'] }),
  a({ id: 'plant.bamboo', name: 'Bamboo clump', tab: 'plants', category: 'plant', group: 'Ornamental', dims: [1.6, 1.6, 4.5], tags: ['bamboo', 'japanese', 'screen'] }),
  a({ id: 'plant.pot', name: 'Potted plant', tab: 'plants', category: 'plant', group: 'Ornamental', dims: [0.6, 0.6, 1.1], materials: ['pot.terracotta', 'pot.white', 'pot.black'], tags: ['pot', 'planter', 'terrace'] }),

  // outdoor
  a({ id: 'outdoor.bench', name: 'Garden bench', tab: 'outdoor', category: 'outdoor', group: 'Seating', dims: [1.6, 0.6, 0.85], materials: ['wood.teak', 'wood.dark', 'metal.black'], tags: ['bench', 'seat'] }),
  a({ id: 'outdoor.table', name: 'Table, chairs and umbrella', tab: 'outdoor', category: 'outdoor', group: 'Seating', dims: [2.6, 2.6, 2.4], materials: ['wood.teak', 'metal.white', 'metal.black'], tags: ['table', 'dining', 'umbrella', 'patio'] }),
  a({ id: 'outdoor.lounger', name: 'Sun lounger', tab: 'outdoor', category: 'outdoor', group: 'Seating', dims: [0.7, 2, 0.6], materials: ['fabric.white', 'fabric.navy', 'wood.teak'], tags: ['pool', 'lounger', 'deck chair'] }),
  a({ id: 'outdoor.pergola', name: 'Pergola', tab: 'outdoor', category: 'outdoor', group: 'Structures', dims: [4, 3, 2.7], materials: ['wood.teak', 'wood.dark', 'metal.black', 'metal.white'], tags: ['pergola', 'shade', 'gazebo'] }),
  a({ id: 'outdoor.fountain', name: 'Fountain', tab: 'outdoor', category: 'outdoor', group: 'Water', dims: [2.4, 2.4, 1.6], materials: ['stone.light', 'stone.dark', 'concrete'], tags: ['fountain', 'water'] }),
  a({ id: 'outdoor.pool', name: 'Swimming pool', tab: 'outdoor', category: 'outdoor', group: 'Water', dims: [9, 4.5, 0.2], materials: ['tile.blue', 'tile.green', 'tile.white'], tags: ['pool', 'swimming', 'water'] }),
  a({ id: 'outdoor.stones', name: 'Decorative stones', tab: 'outdoor', category: 'outdoor', group: 'Garden', dims: [2, 1.4, 0.6], materials: ['stone.light', 'stone.dark'], tags: ['rocks', 'boulders', 'zen'] }),
  a({ id: 'outdoor.planter', name: 'Raised planter', tab: 'outdoor', category: 'outdoor', group: 'Garden', dims: [2.4, 0.8, 0.6], materials: ['concrete', 'wood.teak', 'stone.light'], tags: ['planter', 'box', 'bed'] }),
  a({ id: 'outdoor.lantern', name: 'Stone lantern', tab: 'outdoor', category: 'light', group: 'Garden', dims: [0.6, 0.6, 1.3], materials: ['stone.light', 'stone.dark'], tags: ['japanese', 'lantern', 'light'] }),

  // lights
  a({ id: 'light.bollard', name: 'Garden bollard light', tab: 'outdoor', category: 'light', group: 'Lighting', dims: [0.2, 0.2, 0.8], materials: ['metal.black', 'metal.white'], tags: ['light', 'path', 'bollard'] }),
  a({ id: 'light.post', name: 'Lamp post', tab: 'outdoor', category: 'light', group: 'Lighting', dims: [0.4, 0.4, 3.2], materials: ['metal.black', 'metal.white'], tags: ['street', 'light', 'post'] }),
  a({ id: 'light.spot', name: 'Tree uplight', tab: 'outdoor', category: 'light', group: 'Lighting', dims: [0.2, 0.2, 0.2], materials: ['metal.black'], tags: ['spot', 'uplight', 'light'] }),

  // neighbouring houses (placed in slots, not freely)
  a({ id: 'house.modern', name: 'Modern two-storey', tab: 'houses', group: 'Modern', dims: [12, 10, 6.6], tags: ['modern', 'flat roof', 'contemporary'] }),
  a({ id: 'house.villa', name: 'Contemporary villa', tab: 'houses', group: 'Modern', dims: [15, 12, 6.8], tags: ['villa', 'luxury', 'modern'] }),
  a({ id: 'house.traditional', name: 'Traditional house', tab: 'houses', group: 'Traditional', dims: [11, 9, 5.4], tags: ['traditional', 'pitched roof', 'hip'] }),
  a({ id: 'house.bungalow', name: 'Bungalow with veranda', tab: 'houses', group: 'Traditional', dims: [13, 8, 4.8], tags: ['bungalow', 'veranda', 'colonial'] }),
]

/** a neighbouring house style's defaults */
export const NEIGHBOUR_DEFAULTS: Record<string, { roof: RoofStyle; colour: string; roofColour: string }> = {
  modern: { roof: 'flat', colour: '#e8e4dc', roofColour: '#5a5a5a' },
  villa: { roof: 'flat', colour: '#f2efe8', roofColour: '#4a4a4a' },
  traditional: { roof: 'hip', colour: '#d9c2a0', roofColour: '#8a3b2a' },
  bungalow: { roof: 'hip', colour: '#e3cfa6', roofColour: '#8a3b2a' },
}

/** grass and ground surfaces, painted onto the terrain. Index + 1 is the paint id (0 = base). */
export interface GroundDef { id: string; name: string; tab: 'grass' | 'ground'; colour: string; grass: boolean; tags: string[] }
export const GROUNDS: GroundDef[] = [
  { id: 'grass.short', name: 'Short lawn', tab: 'grass', colour: '#5f8f3a', grass: true, tags: ['lawn'] },
  { id: 'grass.dense', name: 'Dense lawn', tab: 'grass', colour: '#4a7f2c', grass: true, tags: ['lawn', 'thick'] },
  { id: 'grass.tropical', name: 'Tropical grass', tab: 'grass', colour: '#56922f', grass: true, tags: ['kikuyu', 'paspalum', 'broad'] },
  { id: 'grass.dry', name: 'Dry grass', tab: 'grass', colour: '#a99a55', grass: true, tags: ['savanna', 'dry season', 'straw'] },
  { id: 'grass.cover', name: 'Ground cover', tab: 'grass', colour: '#3f6e33', grass: true, tags: ['creeper', 'low'] },
  { id: 'ground.soil', name: 'Soil', tab: 'ground', colour: '#6b4a32', grass: false, tags: ['earth', 'mud', 'bed'] },
  { id: 'ground.gravel', name: 'Gravel', tab: 'ground', colour: '#a7a196', grass: false, tags: ['stones', 'chippings'] },
  { id: 'ground.sand', name: 'Sand', tab: 'ground', colour: '#d8c393', grass: false, tags: ['beach'] },
  { id: 'ground.concrete', name: 'Concrete', tab: 'ground', colour: '#b7b4ad', grass: false, tags: ['slab', 'driveway'] },
  { id: 'ground.paving', name: 'Paving stones', tab: 'ground', colour: '#a8988a', grass: false, tags: ['pavers', 'patio', 'terrace'] },
  { id: 'ground.path', name: 'Garden path (stepping stones)', tab: 'ground', colour: '#8e8a7f', grass: false, tags: ['path', 'stepping'] },
  { id: 'ground.redsoil', name: 'Red earth (murram)', tab: 'ground', colour: '#9a5434', grass: false, tags: ['murram', 'laterite', 'red'] },
]
export const groundIndex = (id: string) => GROUNDS.findIndex((g) => g.id === id) + 1
export const groundById = (id: string) => GROUNDS.find((g) => g.id === id)

/** line tools: roads, drives, paths, boundary walls, fences, hedges */
export const LINE_TYPES = [
  { kind: 'road', name: 'Road', width: 6, height: 0, materials: ['asphalt'] },
  { kind: 'driveway', name: 'Driveway', width: 3.2, height: 0, materials: ['concrete', 'paving', 'gravel', 'asphalt'] },
  { kind: 'path', name: 'Garden path', width: 1.1, height: 0, materials: ['paving', 'gravel', 'stepping', 'concrete'] },
  { kind: 'wall', name: 'Boundary wall', width: 0.2, height: 2.2, materials: ['render.white', 'render.sand', 'stone.light', 'brick'] },
  { kind: 'fence', name: 'Fence', width: 0.06, height: 1.5, materials: ['wood.teak', 'metal.black', 'metal.white'] },
  { kind: 'hedge', name: 'Hedge row', width: 0.8, height: 1.4, materials: ['leaf.dark', 'leaf.green'] },
] as const

export const assetById = (id: string) => ASSETS.find((x) => x.id === id)

/** library search: name, group and tags, case-insensitive, every word must match */
export function search(q: string, tab?: LibraryTab): AssetDef[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return ASSETS.filter((x) => (!tab || x.tab === tab) && words.every((w) => [x.name, x.group, ...x.tags].some((t) => t.toLowerCase().includes(w))))
}

/** material swatches shared by assets and lines */
export const MATERIALS: Record<string, { name: string; colour: string; rough: number; metal?: number }> = {
  'leaf.green': { name: 'Green', colour: '#4f7f34', rough: 0.85 },
  'leaf.dark': { name: 'Dark green', colour: '#2f5a28', rough: 0.85 },
  'leaf.lime': { name: 'Lime', colour: '#86a83a', rough: 0.85 },
  'flower.magenta': { name: 'Magenta', colour: '#c2307a', rough: 0.8 },
  'flower.orange': { name: 'Orange', colour: '#e07b2a', rough: 0.8 },
  'flower.white': { name: 'White', colour: '#f2efe8', rough: 0.8 },
  'flower.yellow': { name: 'Yellow', colour: '#f0c23a', rough: 0.8 },
  'flower.red': { name: 'Red', colour: '#c8322c', rough: 0.8 },
  'flower.purple': { name: 'Purple', colour: '#7a4bb0', rough: 0.8 },
  'flower.mixed': { name: 'Mixed', colour: '#d06a8a', rough: 0.8 },
  'pot.terracotta': { name: 'Terracotta', colour: '#b5643c', rough: 0.9 },
  'pot.white': { name: 'White', colour: '#ecebe6', rough: 0.6 },
  'pot.black': { name: 'Black', colour: '#262626', rough: 0.6 },
  'wood.teak': { name: 'Teak', colour: '#9a6b42', rough: 0.7 },
  'wood.dark': { name: 'Dark wood', colour: '#5a3c26', rough: 0.7 },
  'metal.black': { name: 'Black metal', colour: '#222222', rough: 0.45, metal: 0.6 },
  'metal.white': { name: 'White metal', colour: '#e8e8e4', rough: 0.45, metal: 0.3 },
  'fabric.white': { name: 'White fabric', colour: '#f1efe9', rough: 0.95 },
  'fabric.navy': { name: 'Navy fabric', colour: '#2b3a55', rough: 0.95 },
  'stone.light': { name: 'Light stone', colour: '#cfc8bb', rough: 0.9 },
  'stone.dark': { name: 'Dark stone', colour: '#6f6a64', rough: 0.9 },
  concrete: { name: 'Concrete', colour: '#b9b6af', rough: 0.95 },
  'tile.blue': { name: 'Blue tile', colour: '#2b8fc4', rough: 0.3 },
  'tile.green': { name: 'Green tile', colour: '#2a9c8c', rough: 0.3 },
  'tile.white': { name: 'White tile', colour: '#9fd3e6', rough: 0.3 },
  asphalt: { name: 'Asphalt', colour: '#3a3b3d', rough: 0.95 },
  paving: { name: 'Paving', colour: '#a8988a', rough: 0.9 },
  gravel: { name: 'Gravel', colour: '#a7a196', rough: 1 },
  stepping: { name: 'Stepping stones', colour: '#8e8a7f', rough: 0.9 },
  'render.white': { name: 'White render', colour: '#ece9e2', rough: 0.9 },
  'render.sand': { name: 'Sand render', colour: '#d8c7a6', rough: 0.9 },
  brick: { name: 'Brick', colour: '#a4553b', rough: 0.9 },
}
