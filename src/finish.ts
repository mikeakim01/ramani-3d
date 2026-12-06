/**
 * Interior finishes: a look for the whole house (walls, floors, kitchen, furniture, lighting),
 * which any room can change. "Classic" is the app's original look, and what projects without a
 * finish keep.
 *
 * The three modern styles follow three kinds of interior:
 *  - Dark luxe: matt black kitchen, grey marble island, dark oak floor, black track spotlights
 *  - Bright gallery: white walls, light herringbone floor, black window frames, a ring light
 *  - Warm modern: cream walls, light oak, stone and timber kitchen, warm cove lighting
 */
import type { RoomType } from './types'

export type FinishId = 'classic' | 'dark' | 'gallery' | 'warm'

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
  pendants: 'none' | 'black' | 'globe' | 'brass'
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
      living: plank(['#5a4536', '#4f3c2f', '#634c3b', '#55412f', '#5e4736', '#4a382b'], 'rgba(15,10,5,0.45)', 3.0, 0.5),
      bedroom: plank(['#5a4536', '#4f3c2f', '#634c3b', '#55412f', '#5e4736', '#4a382b'], 'rgba(15,10,5,0.45)', 3.0, 0.5),
      kitchen: plank(['#5a4536', '#4f3c2f', '#634c3b', '#55412f', '#5e4736', '#4a382b'], 'rgba(15,10,5,0.45)', 3.0, 0.5),
      bath: { kind: 'marble', colours: ['#3a3a3c'], line: '#9a968f', tile: 1.6, rough: 0.2 },
      corridor: { kind: 'marble', colours: ['#6f6d6a'], line: '#cfcac2', tile: 2.4, rough: 0.25 },
      garage: { kind: 'conc', colours: ['#8e918e'], line: '', tile: 3, rough: 0.85 },
      terrace: { kind: 'deck', colours: ['#5c4a3a', '#66523f', '#544334'], line: 'rgba(10,6,3,0.55)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#1d1d1f', counter: { colour: '#1a1a1c', vein: '#8d877e' }, island: { colour: '#7d7b78', vein: '#e4e0d8' },
    fabric: '#55565c', fabricWarm: '#5b4a52', linen: '#d9d5ce', timber: '#3d2f26', dark: '#18181a', rug: '#8a8780',
    tread: '#3d2f26', rail: '#121214',
    cove: false, track: true, ring: false, pendants: 'black',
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
    cove: false, track: false, ring: true, pendants: 'globe',
  },
  {
    id: 'warm', name: 'Warm modern', blurb: 'Cream walls, light oak, a stone and timber kitchen, warm cove lighting.',
    wall: '#efe9df', frame: '#3b342d', door: '#b48c63', mainDoor: '#2e2925',
    floors: {
      living: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      bedroom: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      kitchen: tiles('#e7e0d3', '#d3cab9', 1.2, 0.35),
      bath: tiles('#e9e3d8', '#d5ccbd', 0.8, 0.3),
      corridor: plank(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f'], 'rgba(90,60,30,0.28)', 3.0, 0.55),
      garage: { kind: 'conc', colours: ['#aaa69f'], line: '', tile: 3, rough: 0.85 },
      terrace: { kind: 'deck', colours: ['#a07a55', '#ab8560', '#94704d'], line: 'rgba(40,25,10,0.5)', tile: 2.4, rough: 0.7 },
    },
    cabinet: '#c19a70', counter: { colour: '#f3efe7', vein: '#d6cdbd' }, island: { colour: '#e9e3d8', vein: '#cfc4b2' },
    fabric: '#e5dccd', fabricWarm: '#8a5a38', linen: '#f5f1e8', timber: '#5a4030', dark: '#2a2622', rug: '#d8cfbf',
    tread: '#c9a77f', rail: '#2a2622',
    cove: true, track: false, ring: false, pendants: 'brass',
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
