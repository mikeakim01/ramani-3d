/**
 * Interior finishes: a look for the whole house (walls, floors, kitchen, furniture, lighting),
 * which any room can change. "Classic" is the app's original look, and what projects without a
 * finish keep.
 *
 * The three modern styles follow three kinds of interior:
 *  - Dark luxe: matt black kitchen, grey marble island, dark oak floor, black track spotlights
 *  - Bright gallery: white walls, light herringbone floor, black window frames, a ring light
 *  - Warm modern: cream walls, light oak, stone and timber kitchen, warm cove lighting
 *  - White luxe: polished white marble, glass balustrades, cove-lit ceilings, cream lounge, brown poufs
 */
import type { RoomType } from './types'

export type FinishId = 'classic' | 'dark' | 'gallery' | 'warm' | 'white'

/** a floor: planks, herringbone, tiles, marble or plain concrete */
export interface FloorSpec {
  kind: 'plank' | 'herring' | 'tile' | 'marble' | 'conc' | 'deck'
  /** plank or tile colours (one or more), joint or vein colour */
  colours: string[]
  line: string
  /** size of one texture repeat, m */
  tile: number
  rough: number
}

export interface Finish {
  id: FinishId
  name: string
  blurb: string
  /** walls inside and out, ceilings and fascias */
  wall: string
  /** window and door frames, door leaves, the front door */
  frame: string
  door: string
  mainDoor: string
  floors: Record<'living' | 'bedroom' | 'kitchen' | 'bath' | 'corridor' | 'garage' | 'terrace', FloorSpec>
  /** kitchen: units, worktop, island (spec: plain colour or marble) */
  cabinet: string
  counter: { colour: string; vein?: string }
  island: { colour: string; vein?: string }
  /** soft furnishings and timber */
  fabric: string
  fabricWarm: string
  linen: string
  timber: string
  dark: string
  rug: string
  /** stair treads (open stairs) and balustrades */
  tread: string
  rail: string
  /** lighting: warm cove strips round the rooms, black track spots, a ring light, pendants over tables */
  cove: boolean
  track: boolean
  ring: boolean
  pendants: 'none' | 'black' | 'globe' | 'brass' | 'glass' | 'linear'
  /** recessed downlights in the ceiling */
  downlights?: boolean
  /** how the rooms are furnished (modern finishes) */
  look?: {
    /** tall: wall units up to the ceiling and a tall oven column (black kitchen); run: wall units over the worktop */
    kitchen: 'tall' | 'run'
    /** bar: a timber table runs on from the island with chairs; stools: stools along it */
    island: 'bar' | 'stools'
    islandTop: { colour: string; vein?: string }
    stool: string
    /** sectional: an L sofa, armchairs and a fireplace wall; chairs: sofa with two armchairs; lounge: long sofa, poufs, a round rug */
    living: 'sectional' | 'chairs' | 'lounge'
    fireplace: boolean
    /** dining chair backs: the seat's fabric, or the accent (plum on velvet chairs) */
    chairBack: 'fabric' | 'fabricWarm'
  }
}

const plank = (colours: string[], line = 'rgba(40,25,12,0.35)', tile = 2.4, rough = 0.55): FloorSpec => ({ kind: 'plank', colours, line, tile, rough })
const tiles = (base: string, line: string, tile = 1.2, rough = 0.4): FloorSpec => ({ kind: 'tile', colours: [base], line, tile, rough })

export const FINISHES: Finish[] = [
  {
    id: 'classic', name: 'Classic', blurb: 'The original look: white walls, timber floors, tiled kitchen and bathrooms.',
    wall: '#f4f2ec', frame: '#3a3d42', door: '#8a5a36', mainDoor: '#1c1d20',
    floors: {
      living: plank(['#b98a5e', '#c49668', '#ad7f55', '#bf9063', '#b58658', '#c79b6c']),
      bedroom: plank(['#b98a5e', '#c49668', '#ad7f55', '#bf9063', '#b58658', '#c79b6c']),
      kitchen: tiles('#ece7de', '#c9c0b0', 1.2, 0.45),
      bath: tiles('#dfe7ea', '#b9c6cb', 1.2, 0.35),
      corridor: tiles('#e6e1d7', '#cfc8ba', 2.4, 0.5),
      garage: { kind: 'conc', colours: ['#a9aca8'], line: '', tile: 3, rough: 0.9 },
      terrace: { kind: 'deck', colours: ['#9c7a58', '#a8835f', '#8f6f50'], line: 'rgba(30,20,10,0.5)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#f7f7f5', counter: { colour: '#2c2f34' }, island: { colour: '#8b6a4c' },
    fabric: '#5d6b7a', fabricWarm: '#c9b79c', linen: '#f3f1ea', timber: '#8b6a4c', dark: '#2c2f34', rug: '#b4532a',
    tread: '#8b6a4c', rail: '#2a2c30',
    cove: false, track: false, ring: false, pendants: 'none',
  },
  {
    id: 'dark', name: 'Dark luxe', blurb: 'Matt black kitchen, grey marble island, dark oak floors, black track spotlights.',
    wall: '#cfc9c0', frame: '#141416', door: '#2b221c', mainDoor: '#111113',
    floors: {
      living: plank(['#4d4037', '#574a40', '#453a31', '#51443a', '#5b4d42', '#42372f'], 'rgba(15,10,5,0.45)', 3.0, 0.5),
      bedroom: plank(['#4d4037', '#574a40', '#453a31', '#51443a', '#5b4d42', '#42372f'], 'rgba(15,10,5,0.45)', 3.0, 0.5),
      kitchen: plank(['#4d4037', '#574a40', '#453a31', '#51443a', '#5b4d42', '#42372f'], 'rgba(15,10,5,0.45)', 3.0, 0.5),
      bath: { kind: 'marble', colours: ['#3a3a3c'], line: '#9a968f', tile: 1.6, rough: 0.2 },
      corridor: { kind: 'marble', colours: ['#6f6d6a'], line: '#cfcac2', tile: 2.4, rough: 0.25 },
      garage: { kind: 'conc', colours: ['#8e918e'], line: '', tile: 3, rough: 0.85 },
      terrace: { kind: 'deck', colours: ['#5c4a3a', '#66523f', '#544334'], line: 'rgba(10,6,3,0.55)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#1d1d1f', counter: { colour: '#1a1a1c', vein: '#8d877e' }, island: { colour: '#7d7b78', vein: '#e4e0d8' },
    fabric: '#55565c', fabricWarm: '#5b4a52', linen: '#d9d5ce', timber: '#3d2f26', dark: '#18181a', rug: '#8a8780',
    tread: '#3d2f26', rail: '#121214',
    cove: false, track: true, ring: false, pendants: 'linear',
    look: { kitchen: 'tall', island: 'bar', islandTop: { colour: '#7d7b78', vein: '#e4e0d8' }, stool: '#55565c', living: 'sectional', fireplace: false, chairBack: 'fabricWarm' },
  },
  {
    id: 'gallery', name: 'Bright gallery', blurb: 'White walls, light herringbone floors, black window frames and a ring light.',
    wall: '#fbfbf9', frame: '#17171a', door: '#e9e6e0', mainDoor: '#17171a',
    floors: {
      living: { kind: 'herring', colours: ['#cfc7ba', '#d8d1c5', '#c4bcae', '#d3ccbf'], line: 'rgba(90,80,65,0.35)', tile: 1.6, rough: 0.5 },
      bedroom: { kind: 'herring', colours: ['#cfc7ba', '#d8d1c5', '#c4bcae', '#d3ccbf'], line: 'rgba(90,80,65,0.35)', tile: 1.6, rough: 0.5 },
      kitchen: { kind: 'herring', colours: ['#cfc7ba', '#d8d1c5', '#c4bcae', '#d3ccbf'], line: 'rgba(90,80,65,0.35)', tile: 1.6, rough: 0.5 },
      bath: { kind: 'marble', colours: ['#f2f1ee'], line: '#b9b5ad', tile: 1.6, rough: 0.2 },
      corridor: { kind: 'herring', colours: ['#cfc7ba', '#d8d1c5', '#c4bcae', '#d3ccbf'], line: 'rgba(90,80,65,0.35)', tile: 1.6, rough: 0.5 },
      garage: { kind: 'conc', colours: ['#b4b6b3'], line: '', tile: 3, rough: 0.85 },
      terrace: { kind: 'deck', colours: ['#a88f74', '#b39a7e', '#9d856b'], line: 'rgba(40,30,20,0.45)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#f4f3f0', counter: { colour: '#f1f0ec', vein: '#c5c0b6' }, island: { colour: '#3b3e43' },
    fabric: '#ece6dc', fabricWarm: '#d9672e', linen: '#f6f4ef', timber: '#2a2a2d', dark: '#232326', rug: '#c9c2b6',
    tread: '#cfc7ba', rail: '#17171a',
    cove: false, track: false, ring: true, pendants: 'glass', downlights: true,
    look: { kitchen: 'run', island: 'stools', islandTop: { colour: '#f1f0ec', vein: '#c5c0b6' }, stool: '#ece6dc', living: 'chairs', fireplace: false, chairBack: 'fabric' },
  },
  {
    id: 'warm', name: 'Warm modern', blurb: 'Cream walls, light oak, a stone and timber kitchen, warm cove lighting.',
    wall: '#efe9df', frame: '#3b342d', door: '#b48c63', mainDoor: '#2e2925',
    floors: {
      living: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      bedroom: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      kitchen: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      bath: tiles('#e9e3d8', '#d5ccbd', 0.8, 0.3),
      corridor: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      garage: { kind: 'conc', colours: ['#aaa69f'], line: '', tile: 3, rough: 0.85 },
      terrace: { kind: 'deck', colours: ['#a07a55', '#ab8560', '#94704d'], line: 'rgba(40,25,10,0.5)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#c19a70', counter: { colour: '#f3efe7', vein: '#d6cdbd' }, island: { colour: '#e9e3d8', vein: '#cfc4b2' },
    fabric: '#e8e1d4', fabricWarm: '#8a5a38', linen: '#f5f1e8', timber: '#4a3427', dark: '#1f1c1a', rug: '#d8cfbf',
    tread: '#c9a77f', rail: '#2a2622',
    cove: true, track: false, ring: false, pendants: 'glass', downlights: true,
    look: { kitchen: 'run', island: 'stools', islandTop: { colour: '#f3efe7', vein: '#d6cdbd' }, stool: '#1d1d1f', living: 'sectional', fireplace: true, chairBack: 'fabric' },
  },
  {
    id: 'white', name: 'White luxe', blurb: 'Polished white marble floors, glass balustrades, cove-lit ceilings, a cream lounge with brown poufs.',
    wall: '#f6f5f2', frame: '#141416', door: '#efece6', mainDoor: '#141416',
    floors: {
      living: { kind: 'marble', colours: ['#f1efea'], line: '#d9d4ca', tile: 2.4, rough: 0.12 },
      bedroom: plank(['#d8c7ae', '#dfcfb7', '#d2c0a6', '#e3d4bd'], 'rgba(90,70,40,0.25)', 3.0, 0.5),
      kitchen: { kind: 'marble', colours: ['#f1efea'], line: '#d9d4ca', tile: 2.4, rough: 0.12 },
      bath: { kind: 'marble', colours: ['#f4f2ee'], line: '#c9c3b8', tile: 1.6, rough: 0.12 },
      corridor: { kind: 'marble', colours: ['#f1efea'], line: '#d9d4ca', tile: 2.4, rough: 0.12 },
      garage: { kind: 'conc', colours: ['#b9bab7'], line: '', tile: 3, rough: 0.8 },
      terrace: { kind: 'deck', colours: ['#a88f74', '#b39a7e', '#9d856b'], line: 'rgba(40,30,20,0.45)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#f2f1ee', counter: { colour: '#f4f2ee', vein: '#cfc9be' }, island: { colour: '#f4f2ee', vein: '#cfc9be' },
    fabric: '#ece7df', fabricWarm: '#6b4a3a', linen: '#f6f4ef', timber: '#3a2c24', dark: '#0f0f11', rug: '#d3cdc3',
    tread: '#f1efea', rail: '#141416',
    cove: true, track: false, ring: false, pendants: 'none', downlights: true,
    look: { kitchen: 'run', island: 'stools', islandTop: { colour: '#f4f2ee', vein: '#cfc9be' }, stool: '#ece7df', living: 'lounge', fireplace: false, chairBack: 'fabric' },
  },
]

export const finishOf = (id: FinishId | undefined): Finish => FINISHES.find((f) => f.id === id) ?? FINISHES[0]

/** the floor a room gets in a finish: by type, and decks for terraces, balconies and roofs */
export function floorKey(type: RoomType, name = ''): keyof Finish['floors'] {
  if (/terrace|balcon|deck|roof\s*top|veranda|patio|baraza/i.test(name)) return 'terrace'
  switch (type) {
    case 'bath': return 'bath'
    case 'kitchen': return 'kitchen'
    case 'garage': case 'store': return 'garage'
    case 'corridor': return 'corridor'
    case 'bedroom': case 'office': return 'bedroom'
    default: return 'living'
  }
}
