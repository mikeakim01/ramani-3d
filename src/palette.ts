/**
 * The house's colours and finishing materials: outside walls (paint, textured render, stone,
 * timber, brick, fair-faced concrete, coral stone) with an optional feature finish on the
 * ground or upper floors, the roof covering and its colour, window frames, the front door,
 * inside walls, and floors by kind of room or room by room.
 *
 * A project without a palette looks as it always did (the interior finish decides). The
 * materials carry prices, so the cost estimate follows what is chosen.
 */
import { floorKey, type FinishId, type FloorSpec } from './finish'
import type { RoomLabel, RoomType } from './types'
import type { PriceKey } from './boq/prices'

export type Facade = 'paint' | 'textured' | 'stone' | 'timber' | 'brick' | 'concrete' | 'coral'
export type RoofMat = 'mabati' | 'seam' | 'clay' | 'ctile' | 'stonecoat'
export type FloorMat = 'ceramic' | 'porcelain' | 'terrazzo' | 'marble' | 'oak' | 'walnut' | 'herringbone' | 'vinyl' | 'concrete' | 'carpet' | 'deck'
/** kinds of space whose floors can be set together */
export type FloorZone = 'living' | 'bedroom' | 'kitchen' | 'bath' | 'corridor' | 'terrace'

export interface Palette {
  /** the preset it started from (cleared once anything is changed by hand) */
  preset?: string
  facade: Facade
  walls: string
  /** a second finish on the ground floor or the floors above (none: one finish all round) */
  accent: Facade | 'none'
  accentOn: 'ground' | 'upper'
  accentColour: string
  roofMat: RoofMat
  roof: string
  frames: string
  door: string
  /** inside walls (unset: the interior finish's colour) */
  interior?: string
  /** floors by kind of space (unset: the interior finish's) */
  floors?: Partial<Record<FloorZone, FloorMat>>
}

export interface FacadeDef { id: Facade; name: string; blurb: string; colour: string; tile: number; rough: number; price: PriceKey; desc: string }
export const FACADES: FacadeDef[] = [
  { id: 'paint', name: 'Smooth paint', blurb: 'Rendered and painted, the usual finish.', colour: '#f2efe8', tile: 2, rough: 0.9, price: 'weathercoat', desc: 'Exterior weathercoat paint, two coats, to rendered walls' },
  { id: 'textured', name: 'Textured render', blurb: 'A sprayed or trowelled texture coat, painted.', colour: '#e8dcc6', tile: 1.2, rough: 0.97, price: 'textureCoat', desc: 'Textured render coat, sprayed, with two coats of exterior paint' },
  { id: 'stone', name: 'Stone cladding', blurb: 'Natural stone slips in random courses.', colour: '#b8ab98', tile: 1.6, rough: 0.92, price: 'stoneClad', desc: 'Natural stone cladding, random courses, fixed to render' },
  { id: 'timber', name: 'Timber cladding', blurb: 'Vertical hardwood boards, oiled.', colour: '#9a6b43', tile: 1.2, rough: 0.7, price: 'timberClad', desc: 'Hardwood board cladding on treated battens, oiled' },
  { id: 'brick', name: 'Face brick', blurb: 'Burnt clay brick slips, raked joints.', colour: '#a4553a', tile: 0.9, rough: 0.9, price: 'brickClad', desc: 'Face brick slip cladding, raked joints' },
  { id: 'concrete', name: 'Fair-faced concrete', blurb: 'Board-marked concrete look, sealed.', colour: '#a9a8a3', tile: 2.4, rough: 0.85, price: 'concSeal', desc: 'Fair-faced concrete-look render with clear sealer' },
  { id: 'coral', name: 'Coral stone', blurb: 'Coastal coral rag, lime-washed (Zanzibar style).', colour: '#e7dfcf', tile: 1.4, rough: 0.97, price: 'coralClad', desc: 'Coral stone facing, lime-washed' },
]

export interface RoofDef { id: RoofMat; name: string; colour: string; price: PriceKey; desc: string }
export const ROOF_MATS: RoofDef[] = [
  { id: 'mabati', name: 'Corrugated sheets (mabati)', colour: '#4c535c', price: 'sheet', desc: 'Pre-painted gauge 28 roofing sheets on purlins' },
  { id: 'seam', name: 'Standing seam metal', colour: '#2f3236', price: 'seamSheet', desc: 'Standing seam metal roofing, gauge 26, concealed fixings' },
  { id: 'clay', name: 'Clay tiles', colour: '#b0522e', price: 'clayTile', desc: 'Clay roof tiles on battens' },
  { id: 'ctile', name: 'Concrete tiles', colour: '#5b5e62', price: 'concTile', desc: 'Concrete roof tiles on battens' },
  { id: 'stonecoat', name: 'Stone-coated steel tiles', colour: '#3b3433', price: 'stoneCoat', desc: 'Stone-coated steel roof tiles on battens' },
]

export interface FloorDef { id: FloorMat; name: string; spec: FloorSpec; price: PriceKey | null; desc: string }
const plankSpec = (colours: string[], tile = 3, rough = 0.55): FloorSpec => ({ kind: 'plank', colours, line: 'rgba(40,25,12,0.32)', tile, rough })
export const FLOOR_MATS: FloorDef[] = [
  { id: 'ceramic', name: 'Ceramic tiles', spec: { kind: 'tile', colours: ['#e9e4da'], line: '#cbc3b3', tile: 1.2, rough: 0.45 }, price: 'floorTile', desc: 'Ceramic floor tiles on adhesive, grouted' },
  { id: 'porcelain', name: 'Large porcelain tiles', spec: { kind: 'tile', colours: ['#dcdad5'], line: '#c4c1ba', tile: 2.4, rough: 0.25 }, price: 'porcelain', desc: 'Large-format porcelain tiles 600 × 1200, on adhesive' },
  { id: 'terrazzo', name: 'Terrazzo', spec: { kind: 'conc', colours: ['#e4e0d8'], line: '', tile: 1.6, rough: 0.3 }, price: 'terrazzo', desc: 'Cast-in-place terrazzo, ground and polished' },
  { id: 'marble', name: 'Marble', spec: { kind: 'marble', colours: ['#eeece8'], line: '#b8b2a8', tile: 1.6, rough: 0.2 }, price: 'marbleFloor', desc: 'Marble floor tiles, honed, on bed' },
  { id: 'oak', name: 'Oak boards', spec: plankSpec(['#cdb08c', '#d4b893', '#c5a882', '#d9bf9c', '#c9ab86', '#d1b48f']), price: 'woodFloor', desc: 'Engineered oak floor boards, glued' },
  { id: 'walnut', name: 'Dark walnut boards', spec: plankSpec(['#5a4536', '#4f3c2f', '#634c3b', '#55412f', '#5e4736', '#4a382b']), price: 'woodFloor', desc: 'Engineered walnut floor boards, glued' },
  { id: 'herringbone', name: 'Herringbone oak', spec: { kind: 'herring', colours: ['#cfc7ba', '#d8d1c5', '#c4bcae', '#d3ccbf'], line: 'rgba(90,80,65,0.35)', tile: 1.6, rough: 0.5 }, price: 'herringFloor', desc: 'Herringbone oak parquet, glued and sealed' },
  { id: 'vinyl', name: 'Vinyl planks (SPC)', spec: plankSpec(['#b9a58c', '#c2ad93', '#ae9a80', '#bda991'], 2.4, 0.6), price: 'vinyl', desc: 'SPC vinyl planks, click-fit on underlay' },
  { id: 'concrete', name: 'Polished concrete', spec: { kind: 'conc', colours: ['#a6a7a3'], line: '', tile: 3, rough: 0.35 }, price: 'polishConc', desc: 'Polished concrete topping, sealed' },
  { id: 'carpet', name: 'Carpet', spec: { kind: 'conc', colours: ['#a49d93'], line: '', tile: 0.8, rough: 1 }, price: 'carpet', desc: 'Carpet on underlay, with grippers' },
  { id: 'deck', name: 'Timber decking', spec: { kind: 'deck', colours: ['#a07a55', '#ab8560', '#94704d'], line: 'rgba(40,25,10,0.5)', tile: 2.4, rough: 0.7 }, price: 'decking', desc: 'Hardwood decking on bearers' },
]
export const floorMatOf = (id: FloorMat | undefined) => FLOOR_MATS.find((f) => f.id === id)

/** house paints: a short, named range of colours that suit walls in the sun */
export const PAINTS: { name: string; hex: string }[] = [
  { name: 'Chalk white', hex: '#f6f4ef' }, { name: 'Ivory', hex: '#efe8d8' }, { name: 'Sand', hex: '#e2cfa9' }, { name: 'Savanna', hex: '#d2b483' },
  { name: 'Terracotta', hex: '#b9643f' }, { name: 'Clay red', hex: '#8e3b2a' }, { name: 'Sage', hex: '#a7b39a' }, { name: 'Olive', hex: '#6f7356' },
  { name: 'Ocean blue', hex: '#3f6f8f' }, { name: 'Sky', hex: '#a9c6d6' }, { name: 'Mist', hex: '#d9d6cf' }, { name: 'Pebble grey', hex: '#bdbbb5' }, { name: 'Slate', hex: '#6b6f73' },
  { name: 'Charcoal', hex: '#3c3d40' }, { name: 'Graphite', hex: '#232427' }, { name: 'Teak', hex: '#7a4e2d' }, { name: 'Racing red', hex: '#c8102e' },
]
export const FRAME_COLOURS: { name: string; hex: string }[] = [
  { name: 'Black', hex: '#17171a' }, { name: 'Charcoal', hex: '#3a3d42' }, { name: 'Bronze', hex: '#4a3a2c' }, { name: 'White', hex: '#f2f0ea' }, { name: 'Champagne', hex: '#c8b48e' }, { name: 'Forest green', hex: '#2f4a3a' },
]
export const DOOR_COLOURS: { name: string; hex: string }[] = [
  { name: 'Graphite', hex: '#1c1d20' }, { name: 'Teak', hex: '#6a4126' }, { name: 'Oak', hex: '#b08454' }, { name: 'Racing red', hex: '#b3121f' }, { name: 'Ocean blue', hex: '#244a66' }, { name: 'Sage', hex: '#7d8a6c' }, { name: 'White', hex: '#f2f0ea' },
]
export const ROOF_COLOURS: { name: string; hex: string }[] = [
  { name: 'Charcoal', hex: '#2f3236' }, { name: 'Slate grey', hex: '#5b5e62' }, { name: 'Steel blue', hex: '#3b5266' }, { name: 'Forest green', hex: '#33503e' }, { name: 'Brick red', hex: '#8a3324' }, { name: 'Terracotta', hex: '#b0522e' }, { name: 'Brown', hex: '#4a3328' }, { name: 'Off-white', hex: '#d9d6cf' },
]

export interface Preset { id: string; name: string; blurb: string; p: Omit<Palette, 'preset'> }
export const PRESETS: Preset[] = [
  { id: 'coastal', name: 'Coastal white', blurb: 'Chalk-white walls, charcoal seam roof, black frames, teak door.', p: { facade: 'paint', walls: '#f6f4ef', accent: 'none', accentOn: 'ground', accentColour: '#b8ab98', roofMat: 'seam', roof: '#2f3236', frames: '#17171a', door: '#6a4126' } },
  { id: 'savanna', name: 'Savanna sand', blurb: 'Sand textured render, stone ground floor, terracotta clay tiles.', p: { facade: 'textured', walls: '#e2cfa9', accent: 'stone', accentOn: 'ground', accentColour: '#b8ab98', roofMat: 'clay', roof: '#b0522e', frames: '#4a3a2c', door: '#6a4126' } },
  { id: 'charcoal', name: 'Charcoal and timber', blurb: 'Charcoal walls, timber-clad upper floor, black seam roof.', p: { facade: 'paint', walls: '#3c3d40', accent: 'timber', accentOn: 'upper', accentColour: '#9a6b43', roofMat: 'seam', roof: '#232427', frames: '#17171a', door: '#9a6b43' } },
  { id: 'zanzibar', name: 'Zanzibar coral', blurb: 'Lime-washed coral stone, green frames, carved teak door.', p: { facade: 'coral', walls: '#e7dfcf', accent: 'none', accentOn: 'ground', accentColour: '#b8ab98', roofMat: 'mabati', roof: '#33503e', frames: '#2f4a3a', door: '#6a4126' } },
  { id: 'kilimanjaro', name: 'Kilimanjaro stone', blurb: 'Pebble-grey walls on a stone ground floor, stone-coated roof.', p: { facade: 'paint', walls: '#d9d6cf', accent: 'stone', accentOn: 'ground', accentColour: '#8f877c', roofMat: 'stonecoat', roof: '#3b3433', frames: '#232427', door: '#232427' } },
  { id: 'redearth', name: 'Red earth brick', blurb: 'Face brick with a concrete upper floor, grey tiles, white frames.', p: { facade: 'brick', walls: '#a4553a', accent: 'concrete', accentOn: 'upper', accentColour: '#bdbbb5', roofMat: 'ctile', roof: '#5b5e62', frames: '#f2f0ea', door: '#244a66' } },
  { id: 'concrete', name: 'Modern concrete', blurb: 'Fair-faced concrete, a timber ground floor, slim black frames.', p: { facade: 'concrete', walls: '#a9a8a3', accent: 'timber', accentOn: 'ground', accentColour: '#9a6b43', roofMat: 'seam', roof: '#3a3b3e', frames: '#17171a', door: '#b08454' } },
]

/** a palette that looks like the house does now (smooth paint in the finish's colours, mabati) */
export function startingPalette(wall: string, frame: string, door: string): Palette {
  return { facade: 'paint', walls: wall, accent: 'none', accentOn: 'ground', accentColour: '#b8ab98', roofMat: 'mabati', roof: '#4c535c', frames: frame, door }
}

export const facadeOf = (id: Facade) => FACADES.find((f) => f.id === id) ?? FACADES[0]
export const roofMatOf = (id: RoofMat) => ROOF_MATS.find((r) => r.id === id) ?? ROOF_MATS[0]
export const ZONES: { id: FloorZone; name: string }[] = [
  { id: 'living', name: 'Living and dining' }, { id: 'bedroom', name: 'Bedrooms and study' }, { id: 'kitchen', name: 'Kitchens' },
  { id: 'bath', name: 'Bathrooms' }, { id: 'corridor', name: 'Halls and stairs' }, { id: 'terrace', name: 'Terraces' },
]

/**
 * The floor material a room has been given: its own, else the one chosen for its kind of space.
 * Undefined: none chosen, so the interior finish decides (and the bill keeps ceramic tiles).
 */
export function chosenFloor(pal: Palette | undefined, label: RoomLabel | undefined, type: RoomType, name: string): FloorMat | undefined {
  if (label?.floor) return label.floor
  const k = floorKey(type, name)
  if (k === 'garage') return undefined
  return pal?.floors?.[k]
}

/** the material an interior finish's floor amounts to, for the bill (classic keeps ceramic tiles) */
export function finishFloor(finish: FinishId | undefined, spec: FloorSpec): FloorMat | undefined {
  if (!finish || finish === 'classic') return spec.kind === 'deck' ? 'deck' : undefined
  switch (spec.kind) {
    case 'plank': return finish === 'dark' ? 'walnut' : 'oak'
    case 'herring': return 'herringbone'
    case 'marble': return 'marble'
    case 'tile': return 'porcelain'
    case 'deck': return 'deck'
    default: return undefined
  }
}
