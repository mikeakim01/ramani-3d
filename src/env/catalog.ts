/**
 * The environment asset library: what can be placed, with its size, materials and licence.
 *
 * Built-in assets are generated in code by `builders.ts` / `people.ts` (original work, MIT
 * like the app). An asset with a `file` comes from a model file instead ("<file>.glb#<part>",
 * bundled from src/env/assets and loaded on first use by `files.ts`): the storage racks,
 * from a model the project owner supplied. Its `source` and `licence` say where it came from.
 */
import type { EnvCategory } from './model'
import type { RoofStyle } from '../roof'

export type LibraryTab = 'people' | 'trees' | 'plants' | 'grass' | 'outdoor' | 'interior' | 'storage' | 'houses' | 'ground'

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
  /** model file and part ("storage-racks.glb#heavy"), null = built in code */
  file: string | null
  source: string
  licence: string
  tags: string[]
  /** furniture: true when people can walk over or under it (a rug, wall cabinets) */
  walkable?: boolean
  /** people: where they belong, and the animations they have */
  setting?: 'indoor' | 'outdoor' | 'both'
  clips?: string[]
}

const BUILT_IN = 'Ramani 3D, generated in code'
const MIT = 'MIT (same as the app)'

const a = (d: Omit<AssetDef, 'file' | 'source' | 'licence' | 'materials'> & Partial<Pick<AssetDef, 'materials'>>): AssetDef =>
  ({ file: null, source: BUILT_IN, licence: MIT, materials: [], ...d })

const FABRICS = ['fabric.grey', 'fabric.beige', 'fabric.navy', 'fabric.green', 'fabric.terracotta', 'leather.brown', 'leather.black']
const WOODS = ['wood.oak', 'wood.walnut', 'wood.teak', 'lacquer.white', 'lacquer.black']
const CABINETS = ['lacquer.white', 'lacquer.grey', 'lacquer.green', 'wood.oak', 'wood.walnut', 'lacquer.black']
const BEDS = ['wood.oak', 'wood.walnut', 'fabric.grey', 'fabric.beige', 'fabric.navy', 'lacquer.white']
const APPLIANCES = ['steel.brushed', 'lacquer.white', 'lacquer.black']
const RUGS = ['rug.terracotta', 'rug.cream', 'rug.grey', 'rug.navy', 'rug.green']
const SHADES = ['fabric.white', 'fabric.beige', 'lacquer.black']
const PAINTS = ['paint.white', 'paint.silver', 'paint.black', 'paint.red', 'paint.blue']
/** an interior piece, generated in code (interior.ts) */
const i = (d: { id: string; name: string; group: string; dims: [number, number, number]; materials: string[]; tags: string[]; walkable?: boolean; setting?: AssetDef['setting'] }): AssetDef => ({
  ...d, tab: 'interior', category: 'furniture', tags: [...d.tags, 'interior', 'furniture', 'indoor'], setting: d.setting ?? 'indoor',
  file: null, source: BUILT_IN, licence: MIT,
})

const RACK_FINISHES = ['metal.grey', 'metal.galv', 'metal.black', 'metal.white', 'metal.blue', 'metal.green', 'metal.orange', 'wood.teak']
/** a storage rack: one part of the racks model file */
const r = (d: { id: string; name: string; group: string; part: string; dims: [number, number, number]; tags: string[] }): AssetDef => ({
  id: d.id, name: d.name, tab: 'storage', category: 'furniture', group: d.group, dims: d.dims, tags: [...d.tags, 'storage', 'rack', 'indoor'],
  materials: RACK_FINISHES, file: `storage-racks.glb#${d.part}`, setting: 'both',
  source: 'Storage_racks.fbx, supplied by the project owner (Blender 3.2 export), converted to GLB',
  licence: 'Supplied by the project owner',
})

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

  // interior furniture, built in code by interior.ts: front towards +Z, on the floor (wall cabinets hang at 1.45 m)
  i({ id: 'int.sofa3', name: 'Sofa, 3 seats', group: 'Living room', dims: [2.2, 0.92, 0.85], materials: FABRICS, tags: ['sofa', 'couch', 'settee', 'lounge', 'living'] }),
  i({ id: 'int.sofa2', name: 'Sofa, 2 seats', group: 'Living room', dims: [1.6, 0.92, 0.85], materials: FABRICS, tags: ['sofa', 'loveseat', 'couch', 'living'] }),
  i({ id: 'int.sofaL', name: 'Corner sofa', group: 'Living room', dims: [2.5, 1.92, 0.85], materials: FABRICS, tags: ['sofa', 'corner', 'sectional', 'chaise', 'l-shaped', 'living'] }),
  i({ id: 'int.armchair', name: 'Armchair', group: 'Living room', dims: [0.86, 0.86, 0.85], materials: FABRICS, tags: ['chair', 'armchair', 'lounge', 'living'] }),
  i({ id: 'int.coffee', name: 'Coffee table', group: 'Living room', dims: [1.2, 0.62, 0.42], materials: WOODS, tags: ['table', 'coffee', 'living'] }),
  i({ id: 'int.sidetable', name: 'Side table', group: 'Living room', dims: [0.5, 0.5, 0.55], materials: WOODS, tags: ['table', 'side', 'round', 'living'] }),
  i({ id: 'int.tvunit', name: 'TV unit with TV', group: 'Living room', dims: [1.8, 0.42, 1.32], materials: WOODS, tags: ['tv', 'television', 'media', 'console', 'living'] }),
  i({ id: 'int.bookcase', name: 'Bookcase', group: 'Living room', dims: [1.0, 0.34, 2.0], materials: WOODS, tags: ['books', 'shelves', 'library', 'study'] }),
  i({ id: 'int.floorlamp', name: 'Floor lamp', group: 'Living room', dims: [0.4, 0.4, 1.62], materials: SHADES, tags: ['lamp', 'light', 'reading'], walkable: false }),
  i({ id: 'int.rug', name: 'Rug', group: 'Living room', dims: [2.4, 1.7, 0.012], materials: RUGS, tags: ['rug', 'carpet', 'mat'], walkable: true }),
  i({ id: 'int.dining6', name: 'Dining table, 6 seats', group: 'Dining', dims: [1.8, 1.96, 0.9], materials: WOODS, tags: ['dining', 'table', 'chairs', 'meza'] }),
  i({ id: 'int.dining4', name: 'Dining table, 4 seats', group: 'Dining', dims: [1.2, 1.96, 0.9], materials: WOODS, tags: ['dining', 'table', 'chairs', 'meza'] }),
  i({ id: 'int.chair', name: 'Dining chair', group: 'Dining', dims: [0.44, 0.46, 0.92], materials: WOODS, tags: ['chair', 'dining', 'kiti'] }),
  i({ id: 'int.barstool', name: 'Bar stool', group: 'Dining', dims: [0.4, 0.4, 0.75], materials: WOODS, tags: ['stool', 'bar', 'counter'] }),
  i({ id: 'int.bedking', name: 'King bed (180 cm)', group: 'Bedroom', dims: [1.94, 2.15, 1.05], materials: BEDS, tags: ['bed', 'double', 'king', 'master', 'kitanda'] }),
  i({ id: 'int.bedqueen', name: 'Double bed (150 cm)', group: 'Bedroom', dims: [1.64, 2.15, 1.05], materials: BEDS, tags: ['bed', 'double', 'queen', 'kitanda'] }),
  i({ id: 'int.bedsingle', name: 'Single bed (90 cm)', group: 'Bedroom', dims: [1.09, 2.15, 1.05], materials: BEDS, tags: ['bed', 'single', 'child', 'kitanda'] }),
  i({ id: 'int.bunk', name: 'Bunk bed', group: 'Bedroom', dims: [1.12, 2.06, 1.65], materials: WOODS, tags: ['bed', 'bunk', 'children', 'kids', 'double-decker'] }),
  i({ id: 'int.nightstand', name: 'Bedside table and lamp', group: 'Bedroom', dims: [0.46, 0.41, 0.82], materials: WOODS, tags: ['bedside', 'nightstand', 'lamp'] }),
  i({ id: 'int.wardrobe2', name: 'Wardrobe, 2 doors', group: 'Bedroom', dims: [1.1, 0.64, 2.1], materials: CABINETS, tags: ['wardrobe', 'closet', 'cupboard', 'kabati'] }),
  i({ id: 'int.wardrobe3', name: 'Wardrobe, 3 doors', group: 'Bedroom', dims: [1.65, 0.64, 2.1], materials: CABINETS, tags: ['wardrobe', 'closet', 'cupboard', 'kabati'] }),
  i({ id: 'int.dresser', name: 'Dresser with mirror', group: 'Bedroom', dims: [1.2, 0.48, 1.72], materials: WOODS, tags: ['dresser', 'drawers', 'mirror', 'dressing table'] }),
  i({ id: 'int.cot', name: 'Baby cot', group: 'Bedroom', dims: [0.71, 1.31, 0.95], materials: WOODS, tags: ['cot', 'crib', 'baby', 'nursery'] }),
  i({ id: 'int.kbase', name: 'Kitchen base units (1.2 m)', group: 'Kitchen', dims: [1.22, 0.62, 0.9], materials: CABINETS, tags: ['kitchen', 'cabinet', 'counter', 'worktop'] }),
  i({ id: 'int.ksink', name: 'Sink unit (1.2 m)', group: 'Kitchen', dims: [1.22, 0.62, 1.16], materials: CABINETS, tags: ['kitchen', 'sink', 'tap', 'cabinet'] }),
  i({ id: 'int.kwall', name: 'Wall cabinets (1.2 m)', group: 'Kitchen', dims: [1.2, 0.37, 2.15], materials: CABINETS, tags: ['kitchen', 'wall', 'cabinet', 'cupboard'], walkable: true }),
  i({ id: 'int.cooker', name: 'Cooker with oven', group: 'Kitchen', dims: [0.6, 0.65, 0.9], materials: APPLIANCES, tags: ['cooker', 'stove', 'oven', 'hob', 'jiko'] }),
  i({ id: 'int.fridge', name: 'Fridge-freezer', group: 'Kitchen', dims: [0.84, 0.74, 1.84], materials: APPLIANCES, tags: ['fridge', 'refrigerator', 'freezer', 'friji'] }),
  i({ id: 'int.island', name: 'Kitchen island with stools', group: 'Kitchen', dims: [1.84, 1.27, 0.9], materials: CABINETS, tags: ['kitchen', 'island', 'breakfast', 'bar', 'stools'] }),
  i({ id: 'int.islandstone', name: 'Marble island with stools', group: 'Kitchen', dims: [2.4, 1.31, 0.98], materials: ['stone.grey', 'stone.white', 'stone.black', 'wood.walnut'], tags: ['kitchen', 'island', 'marble', 'stone', 'waterfall', 'bar', 'stools'] }),
  i({ id: 'int.pendants', name: 'Pendant lights, three', group: 'Lighting', dims: [1.8, 0.3, 2.8], materials: ['metal.black', 'metal.brass', 'fabric.white'], tags: ['pendant', 'light', 'lamp', 'ceiling', 'island', 'dining', 'taa'], walkable: true }),
  i({ id: 'int.ringlight', name: 'Ring light', group: 'Lighting', dims: [1.25, 1.25, 2.8], materials: ['metal.black', 'metal.brass', 'lacquer.white'], tags: ['ring', 'halo', 'chandelier', 'light', 'ceiling', 'taa'], walkable: true }),
  i({ id: 'int.tracklight', name: 'Track spotlights', group: 'Lighting', dims: [2.4, 0.1, 2.8], materials: ['metal.black', 'lacquer.white'], tags: ['track', 'spot', 'spotlight', 'light', 'ceiling', 'taa'], walkable: true }),
  i({ id: 'int.fireplace', name: 'Fireplace wall', group: 'Living room', dims: [2.4, 0.45, 2.8], materials: ['stone.grey', 'stone.white', 'stone.black', 'lacquer.white'], tags: ['fireplace', 'fire', 'feature wall', 'hearth', 'living'] }),
  i({ id: 'int.toilet', name: 'Toilet', group: 'Bathroom', dims: [0.4, 0.62, 0.8], materials: [], tags: ['toilet', 'wc', 'choo', 'bathroom'] }),
  i({ id: 'int.vanity', name: 'Basin with vanity and mirror', group: 'Bathroom', dims: [0.82, 0.5, 1.95], materials: CABINETS, tags: ['basin', 'sink', 'vanity', 'mirror', 'bathroom'] }),
  i({ id: 'int.shower', name: 'Shower enclosure', group: 'Bathroom', dims: [0.92, 0.9, 2.08], materials: [], tags: ['shower', 'bathroom', 'glass'] }),
  i({ id: 'int.bathtub', name: 'Bathtub', group: 'Bathroom', dims: [1.7, 0.75, 0.7], materials: [], tags: ['bath', 'bathtub', 'tub', 'bathroom'] }),
  i({ id: 'int.desk', name: 'Desk with monitor', group: 'Office and laundry', dims: [1.4, 0.7, 1.24], materials: WOODS, tags: ['desk', 'office', 'study', 'computer', 'work'] }),
  i({ id: 'int.officechair', name: 'Office chair', group: 'Office and laundry', dims: [0.62, 0.74, 1.08], materials: FABRICS, tags: ['chair', 'office', 'swivel', 'desk'] }),
  i({ id: 'int.washer', name: 'Washing machine', group: 'Office and laundry', dims: [0.6, 0.64, 0.85], materials: APPLIANCES, tags: ['washing machine', 'washer', 'laundry', 'dobi'] }),
  i({ id: 'int.workbench', name: 'Workbench with pegboard', group: 'Garage', dims: [1.8, 0.7, 1.9], materials: ['metal.grey', 'metal.blue', 'metal.orange', 'metal.black', 'metal.green'], tags: ['workbench', 'tools', 'garage', 'workshop'] }),
  i({ id: 'int.car', name: 'Car (saloon)', group: 'Garage', dims: [1.94, 4.5, 1.31], materials: PAINTS, tags: ['car', 'vehicle', 'gari', 'garage', 'parking', 'driveway'], setting: 'both' }),

  // storage racks, from a model file the project owner supplied (Storage_racks.fbx, converted to
  // one GLB, metres, fronts facing +Z). Indoors they stand on the ground floor.
  r({ id: 'storage.heavy', name: 'Heavy-duty shelf, 5 tiers', group: 'Shelving', part: 'heavy', dims: [1.7, 0.73, 1.8], tags: ['shelf', 'shelving', 'garage', 'warehouse', 'tyres', 'boltless'] }),
  r({ id: 'storage.slim', name: 'Slim shelf, 5 tiers', group: 'Shelving', part: 'slim', dims: [1.25, 0.46, 1.63], tags: ['shelf', 'shelving', 'pantry', 'store', 'braced'] }),
  r({ id: 'storage.backed', name: 'Shelf unit with back panel', group: 'Shelving', part: 'backed', dims: [1.22, 0.52, 1.58], tags: ['shelf', 'cabinet', 'bookcase', 'store', 'pantry'] }),
  r({ id: 'storage.rail', name: 'Rack with top rail', group: 'Racks', part: 'rail', dims: [1.45, 0.57, 1.49], tags: ['rack', 'rail', 'hanging', 'laundry', 'shoes', 'garage'] }),
  r({ id: 'storage.gondola', name: 'Shop shelf, double-sided', group: 'Shop', part: 'gondola', dims: [2.18, 0.79, 1.78], tags: ['shop', 'gondola', 'retail', 'supermarket', 'duka', 'shelf'] }),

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
  'fabric.grey': { name: 'Grey fabric', colour: '#8a8b8c', rough: 0.95 },
  'fabric.beige': { name: 'Beige fabric', colour: '#cdbb9c', rough: 0.95 },
  'fabric.green': { name: 'Green fabric', colour: '#5d7356', rough: 0.95 },
  'fabric.terracotta': { name: 'Terracotta fabric', colour: '#b5643c', rough: 0.95 },
  'leather.brown': { name: 'Brown leather', colour: '#6b4128', rough: 0.55 },
  'leather.black': { name: 'Black leather', colour: '#232222', rough: 0.5 },
  'wood.oak': { name: 'Oak', colour: '#b08454', rough: 0.6 },
  'stone.grey': { name: 'Grey marble', colour: '#7f7c78', rough: 0.3 },
  'stone.white': { name: 'White marble', colour: '#ecebe6', rough: 0.25 },
  'stone.black': { name: 'Black marble', colour: '#262628', rough: 0.25 },
  'metal.brass': { name: 'Brass', colour: '#b08d57', rough: 0.3, metal: 0.85 },
  'wood.walnut': { name: 'Walnut', colour: '#5e3f2a', rough: 0.55 },
  'lacquer.white': { name: 'White', colour: '#efede8', rough: 0.4 },
  'lacquer.grey': { name: 'Grey', colour: '#8f9396', rough: 0.4 },
  'lacquer.green': { name: 'Sage green', colour: '#7d9384', rough: 0.4 },
  'lacquer.black': { name: 'Black', colour: '#232425', rough: 0.4 },
  'steel.brushed': { name: 'Brushed steel', colour: '#c2c6ca', rough: 0.3, metal: 0.8 },
  'rug.cream': { name: 'Cream rug', colour: '#d9cfbb', rough: 1 },
  'rug.grey': { name: 'Grey rug', colour: '#7d7f82', rough: 1 },
  'rug.terracotta': { name: 'Terracotta rug', colour: '#a85a3a', rough: 1 },
  'rug.navy': { name: 'Navy rug', colour: '#2f3d5c', rough: 1 },
  'rug.green': { name: 'Green rug', colour: '#4f6b4c', rough: 1 },
  'paint.white': { name: 'White paint', colour: '#eeeeec', rough: 0.25, metal: 0.3 },
  'paint.silver': { name: 'Silver paint', colour: '#a9adb2', rough: 0.25, metal: 0.7 },
  'paint.black': { name: 'Black paint', colour: '#18191b', rough: 0.25, metal: 0.4 },
  'paint.red': { name: 'Red paint', colour: '#a3161b', rough: 0.25, metal: 0.4 },
  'paint.blue': { name: 'Blue paint', colour: '#1f4f8f', rough: 0.25, metal: 0.4 },
  'metal.grey': { name: 'Grey steel', colour: '#8d959c', rough: 0.45, metal: 0.55 },
  'metal.galv': { name: 'Galvanised', colour: '#b9c0c4', rough: 0.35, metal: 0.75 },
  'metal.blue': { name: 'Blue enamel', colour: '#2f5f8f', rough: 0.4, metal: 0.35 },
  'metal.green': { name: 'Green enamel', colour: '#3c6e4c', rough: 0.4, metal: 0.35 },
  'metal.orange': { name: 'Orange enamel', colour: '#d0622a', rough: 0.4, metal: 0.35 },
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
