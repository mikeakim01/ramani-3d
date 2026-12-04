/**
 * The price list for the bill of quantities, in Tanzanian shillings, for Dar es Salaam.
 *
 * Materials and labour are priced once here; every item in the bill is built from them
 * (its "recipe"), so changing the price of cement changes the walling, plaster and concrete
 * rates together. Every price can be changed in the Cost panel and is saved with the
 * project. Each default says where it came from: a published figure (with its source and
 * month), or an estimate to check with a supplier.
 */
export type PriceKey =
  | 'cement' | 'sand' | 'aggregate' | 'hardcore' | 'block100' | 'block125' | 'block150' | 'block200' | 'brick' | 'stone'
  | 'rebar' | 'mesh' | 'dpm' | 'formwork' | 'sheet' | 'ridge' | 'trusses' | 'fascia' | 'gutter' | 'membrane'
  | 'floorTile' | 'wallTile' | 'adhesive' | 'skirting' | 'emulsion' | 'weathercoat' | 'ceiling' | 'gypsumWall'
  | 'doorInt' | 'doorExt' | 'doorDouble' | 'doorSliding' | 'winCasement' | 'winSliding' | 'winFixed' | 'winLouvre' | 'grille'
  | 'electrical' | 'plumbing' | 'sanitary' | 'sink'
  | 'fundi' | 'helper'

export interface Price {
  key: PriceKey
  group: 'Materials' | 'Roofing' | 'Finishes' | 'Doors and windows' | 'Services' | 'Labour'
  label: string
  unit: string
  /** TZS per unit */
  rate: number
  /** where the figure comes from */
  basis: string
}

const CITIZEN_CEMENT = 'Factory depot price in Dar es Salaam, Aug 2026 (TZS 18,200, Daily News) and retail about TZS 18,500 (The Citizen, Jul 2026)'
const ESTIMATE = 'Estimate: check with your supplier'

export const PRICES: Price[] = [
  { key: 'cement', group: 'Materials', label: 'Cement, 50 kg bag (32.5R/42.5)', unit: 'bag', rate: 18500, basis: CITIZEN_CEMENT },
  { key: 'sand', group: 'Materials', label: 'Sand, delivered', unit: 'm³', rate: 45000, basis: ESTIMATE },
  { key: 'aggregate', group: 'Materials', label: 'Aggregate (kokoto) 20 mm, delivered', unit: 'm³', rate: 65000, basis: ESTIMATE },
  { key: 'hardcore', group: 'Materials', label: 'Hardcore, delivered', unit: 'm³', rate: 35000, basis: ESTIMATE },
  { key: 'block100', group: 'Materials', label: 'Sandcrete block 4" (100 mm)', unit: 'nr', rate: 950, basis: ESTIMATE },
  { key: 'block125', group: 'Materials', label: 'Sandcrete block 5" (125 mm)', unit: 'nr', rate: 1100, basis: 'Kigamboni block yard listing, Jiji.co.tz, 2026' },
  { key: 'block150', group: 'Materials', label: 'Sandcrete block 6" (150 mm)', unit: 'nr', rate: 1350, basis: 'Kigamboni block yard listing, Jiji.co.tz, 2026' },
  { key: 'block200', group: 'Materials', label: 'Sandcrete block 8" (200 mm)', unit: 'nr', rate: 1700, basis: ESTIMATE },
  { key: 'brick', group: 'Materials', label: 'Burnt clay brick', unit: 'nr', rate: 350, basis: ESTIMATE },
  { key: 'stone', group: 'Materials', label: 'Dressed walling stone', unit: 'm³', rate: 90000, basis: ESTIMATE },
  { key: 'rebar', group: 'Materials', label: 'Reinforcement bars (Y12 bar of 12 m ≈ 10.7 kg at TZS 25,000)', unit: 'kg', rate: 2350, basis: '12 mm bar at TZS 25,000 (The Citizen, Jul 2026, Dodoma prices)' },
  { key: 'mesh', group: 'Materials', label: 'BRC mesh A142', unit: 'm²', rate: 9000, basis: ESTIMATE },
  { key: 'dpm', group: 'Materials', label: 'Polythene damp-proof membrane (1000 gauge)', unit: 'm²', rate: 1500, basis: ESTIMATE },
  { key: 'formwork', group: 'Materials', label: 'Formwork to slab soffits and beams (timber, reused)', unit: 'm²', rate: 12000, basis: ESTIMATE },
  { key: 'sheet', group: 'Roofing', label: 'Pre-painted roofing sheets, gauge 28 (IT5/box profile), fixed', unit: 'm²', rate: 23000, basis: 'Gauge 28 IT5 at TZS 23,000 per metre run of about 1 m cover (Jiji.co.tz listings, 2026)' },
  { key: 'ridge', group: 'Roofing', label: 'Ridge and hip capping, pre-painted', unit: 'm', rate: 15000, basis: ESTIMATE },
  { key: 'trusses', group: 'Roofing', label: 'Treated timber trusses, wall plate and purlins (per m² of roof on plan)', unit: 'm²', rate: 45000, basis: ESTIMATE },
  { key: 'fascia', group: 'Roofing', label: 'Fascia and barge boards, painted', unit: 'm', rate: 12000, basis: ESTIMATE },
  { key: 'gutter', group: 'Roofing', label: 'PVC gutter with brackets and downpipes', unit: 'm', rate: 25000, basis: ESTIMATE },
  { key: 'membrane', group: 'Roofing', label: 'Torch-on waterproofing membrane to flat roof', unit: 'm²', rate: 28000, basis: ESTIMATE },
  { key: 'floorTile', group: 'Finishes', label: 'Ceramic floor tiles', unit: 'm²', rate: 25000, basis: 'Middle of TZS 18,000–45,000 per m² (Tupangishe, 2026)' },
  { key: 'wallTile', group: 'Finishes', label: 'Ceramic wall tiles', unit: 'm²', rate: 25000, basis: 'Middle of TZS 18,000–45,000 per m² (Tupangishe, 2026)' },
  { key: 'adhesive', group: 'Finishes', label: 'Tile adhesive and grout', unit: 'm²', rate: 4000, basis: ESTIMATE },
  { key: 'skirting', group: 'Finishes', label: 'Tile skirting 100 mm', unit: 'm', rate: 3500, basis: ESTIMATE },
  { key: 'emulsion', group: 'Finishes', label: 'Emulsion paint, 20 L bucket', unit: 'bucket', rate: 130000, basis: ESTIMATE },
  { key: 'weathercoat', group: 'Finishes', label: 'Exterior weathercoat paint, 20 L bucket', unit: 'bucket', rate: 180000, basis: ESTIMATE },
  { key: 'ceiling', group: 'Finishes', label: 'Gypsum board ceiling on brandering, complete', unit: 'm²', rate: 35000, basis: ESTIMATE },
  { key: 'gypsumWall', group: 'Finishes', label: 'Gypsum board partition on steel studs, complete', unit: 'm²', rate: 55000, basis: ESTIMATE },
  { key: 'doorInt', group: 'Doors and windows', label: 'Internal flush door with hardwood frame, hinges and lock', unit: 'nr', rate: 450000, basis: ESTIMATE },
  { key: 'doorExt', group: 'Doors and windows', label: 'External solid hardwood or steel security door, complete', unit: 'nr', rate: 950000, basis: ESTIMATE },
  { key: 'doorDouble', group: 'Doors and windows', label: 'Double door, complete', unit: 'nr', rate: 1200000, basis: ESTIMATE },
  { key: 'doorSliding', group: 'Doors and windows', label: 'Aluminium sliding glazed door', unit: 'm²', rate: 250000, basis: ESTIMATE },
  { key: 'winCasement', group: 'Doors and windows', label: 'Aluminium casement window, glazed', unit: 'm²', rate: 220000, basis: 'Aluminium windows advertised at TZS 350,000–450,000 each in Dar es Salaam (Jiji.co.tz, 2026)' },
  { key: 'winSliding', group: 'Doors and windows', label: 'Aluminium sliding window, glazed', unit: 'm²', rate: 200000, basis: 'Aluminium windows advertised at TZS 350,000–450,000 each in Dar es Salaam (Jiji.co.tz, 2026)' },
  { key: 'winFixed', group: 'Doors and windows', label: 'Aluminium fixed window, glazed', unit: 'm²', rate: 150000, basis: ESTIMATE },
  { key: 'winLouvre', group: 'Doors and windows', label: 'Aluminium louvre window with glass blades', unit: 'm²', rate: 160000, basis: ESTIMATE },
  { key: 'grille', group: 'Doors and windows', label: 'Burglar-proof steel grille, painted', unit: 'm²', rate: 60000, basis: ESTIMATE },
  { key: 'electrical', group: 'Services', label: 'Electrical installation: conduits, wiring, sockets, lights, board (per m² of floor)', unit: 'm²', rate: 35000, basis: ESTIMATE },
  { key: 'plumbing', group: 'Services', label: 'Plumbing: water supply and drainage pipework (per m² of floor)', unit: 'm²', rate: 20000, basis: ESTIMATE },
  { key: 'sanitary', group: 'Services', label: 'Bathroom fittings: WC, basin, shower, taps', unit: 'set', rate: 1500000, basis: ESTIMATE },
  { key: 'sink', group: 'Services', label: 'Kitchen sink with taps', unit: 'nr', rate: 400000, basis: ESTIMATE },
  { key: 'fundi', group: 'Labour', label: 'Skilled tradesman (fundi)', unit: 'day', rate: 30000, basis: 'TZS 15,000–50,000 a day by skill (EstimationQS, 2025)' },
  { key: 'helper', group: 'Labour', label: 'Labourer (msaidizi)', unit: 'day', rate: 15000, basis: 'TZS 15,000–50,000 a day by skill (EstimationQS, 2025)' },
]

export const priceByKey = (k: PriceKey) => PRICES.find((p) => p.key === k)!

/** the prices in force: the defaults with the project's own changes */
export function pricesOf(overrides: Partial<Record<PriceKey, number>> = {}): Record<PriceKey, number> {
  const out = {} as Record<PriceKey, number>
  for (const p of PRICES) out[p.key] = overrides[p.key] ?? p.rate
  return out
}

/** the month the default prices were gathered */
export const PRICES_AS_OF = 'December 2026'
