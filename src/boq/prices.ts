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
  // finishing materials chosen in House colours and materials (supplied and fixed, per m²)
  | 'textureCoat' | 'stoneClad' | 'timberClad' | 'brickClad' | 'concSeal' | 'coralClad'
  | 'seamSheet' | 'clayTile' | 'concTile' | 'stoneCoat'
  | 'porcelain' | 'terrazzo' | 'marbleFloor' | 'woodFloor' | 'herringFloor' | 'vinyl' | 'polishConc' | 'carpet' | 'decking'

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
  { key: 'textureCoat', group: 'Finishes', label: 'Textured render coat with exterior paint, applied', unit: 'm²', rate: 18000, basis: ESTIMATE },
  { key: 'stoneClad', group: 'Finishes', label: 'Natural stone cladding, supplied and fixed', unit: 'm²', rate: 85000, basis: ESTIMATE },
  { key: 'timberClad', group: 'Finishes', label: 'Hardwood board cladding on battens, supplied and fixed', unit: 'm²', rate: 95000, basis: ESTIMATE },
  { key: 'brickClad', group: 'Finishes', label: 'Face brick slip cladding, supplied and fixed', unit: 'm²', rate: 65000, basis: ESTIMATE },
  { key: 'concSeal', group: 'Finishes', label: 'Concrete-look render with clear sealer, applied', unit: 'm²', rate: 22000, basis: ESTIMATE },
  { key: 'coralClad', group: 'Finishes', label: 'Coral stone facing, lime-washed, supplied and fixed', unit: 'm²', rate: 70000, basis: ESTIMATE },
  { key: 'seamSheet', group: 'Roofing', label: 'Standing seam metal roofing, gauge 26, fixed', unit: 'm²', rate: 38000, basis: ESTIMATE },
  { key: 'clayTile', group: 'Roofing', label: 'Clay roof tiles with battens, fixed', unit: 'm²', rate: 55000, basis: ESTIMATE },
  { key: 'concTile', group: 'Roofing', label: 'Concrete roof tiles with battens, fixed', unit: 'm²', rate: 40000, basis: ESTIMATE },
  { key: 'stoneCoat', group: 'Roofing', label: 'Stone-coated steel roof tiles with battens, fixed', unit: 'm²', rate: 45000, basis: ESTIMATE },
  { key: 'porcelain', group: 'Finishes', label: 'Large-format porcelain floor tiles, laid', unit: 'm²', rate: 55000, basis: ESTIMATE },
  { key: 'terrazzo', group: 'Finishes', label: 'Terrazzo floor, cast, ground and polished', unit: 'm²', rate: 60000, basis: ESTIMATE },
  { key: 'marbleFloor', group: 'Finishes', label: 'Marble floor tiles, laid and honed', unit: 'm²', rate: 120000, basis: ESTIMATE },
  { key: 'woodFloor', group: 'Finishes', label: 'Engineered timber floor boards, laid', unit: 'm²', rate: 85000, basis: ESTIMATE },
  { key: 'herringFloor', group: 'Finishes', label: 'Herringbone oak parquet, laid and sealed', unit: 'm²', rate: 110000, basis: ESTIMATE },
  { key: 'vinyl', group: 'Finishes', label: 'SPC vinyl planks on underlay, laid', unit: 'm²', rate: 38000, basis: ESTIMATE },
  { key: 'polishConc', group: 'Finishes', label: 'Polished concrete topping, sealed', unit: 'm²', rate: 45000, basis: ESTIMATE },
  { key: 'carpet', group: 'Finishes', label: 'Carpet on underlay, fitted', unit: 'm²', rate: 35000, basis: ESTIMATE },
  { key: 'decking', group: 'Finishes', label: 'Hardwood decking on bearers, laid', unit: 'm²', rate: 90000, basis: ESTIMATE },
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

// ------------------------------------------------------------------ where a price came from, and how sure it is

/** a price the project (or the price book) has: from a supplier's quote, a price sheet, or typed in */
export interface PriceInfo { date: string; source: string; kind: 'quote' | 'import' | 'own' }

/** the date the default list was gathered, for its age */
export const PRICES_DATE = '2026-12-04'
export const isEstimate = (k: PriceKey) => priceByKey(k).basis === ESTIMATE

/** days between two ISO dates */
export const ageDays = (date: string, today = new Date().toISOString().slice(0, 10)) => Math.max(0, Math.round((Date.parse(today) - Date.parse(date)) / 86400000)) || 0
/** a price older than this is flagged as old */
export const STALE_DAYS = 90

/**
 * How far a price may be off, as a fraction: a recent quote ±5%, a supplier's price sheet
 * ±8%, a price typed in ±10%, a published figure ±15%, an estimate ±30%; prices older than
 * three months +10%, older than a year +20%.
 */
export function uncertainty(k: PriceKey, info: PriceInfo | undefined, own: boolean, today?: string): number {
  let u = info ? { quote: 0.05, import: 0.08, own: 0.1 }[info.kind] : own ? 0.1 : isEstimate(k) ? 0.3 : 0.15
  const age = ageDays(info?.date ?? PRICES_DATE, today)
  if (age > 365) u += 0.2
  else if (age > STALE_DAYS) u += 0.1
  return u
}

/** names suppliers in Dar es Salaam use, for the quote request */
export const SWAHILI: Partial<Record<PriceKey, string>> = {
  cement: 'Saruji, mfuko wa kilo 50', sand: 'Mchanga', aggregate: 'Kokoto (20 mm)', hardcore: 'Mawe ya kujazia (hardcore)',
  block100: 'Tofali la inchi 4', block125: 'Tofali la inchi 5', block150: 'Tofali la inchi 6', block200: 'Tofali la inchi 8',
  brick: 'Tofali la kuchoma', stone: 'Mawe ya kujengea', rebar: 'Nondo (kwa kilo; au bei ya nondo moja ya mita 12 na ukubwa wake)',
  mesh: 'BRC mesh A142', dpm: 'Nailoni ya DPM (gauge 1000)', formwork: 'Mbao na plywood za kenchi', sheet: 'Bati la rangi geji 28 (kwa mita)',
  ridge: 'Kofia ya bati (ridge)', trusses: 'Kenchi za mbao na papi', fascia: 'Fascia board', gutter: 'Mifereji ya PVC (gutters)', membrane: 'Membrane ya kuzuia maji',
  floorTile: 'Vigae vya sakafu', wallTile: 'Vigae vya ukutani', adhesive: 'Gundi ya vigae na grout', skirting: 'Skirting ya vigae',
  emulsion: 'Rangi ya ndani (emulsion), ndoo lita 20', weathercoat: 'Rangi ya nje (weathercoat), ndoo lita 20', ceiling: 'Gypsum ceiling, pamoja na ufundi',
  gypsumWall: 'Ukuta wa gypsum', doorInt: 'Mlango wa ndani na fremu', doorExt: 'Mlango wa nje / wa chuma', doorDouble: 'Mlango wa milango miwili',
  doorSliding: 'Mlango wa aluminium wa kuteleza', winCasement: 'Dirisha la aluminium (casement)', winSliding: 'Dirisha la aluminium la kuteleza',
  winFixed: 'Dirisha la aluminium lisilofunguka', winLouvre: 'Dirisha la louvre', grille: 'Grili za madirisha', sanitary: 'Seti ya choo (WC, sinki, bafu, bomba)', sink: 'Sinki ya jikoni',
  stoneClad: 'Mawe ya kupamba ukuta (cladding)', timberClad: 'Mbao za kupamba ukuta', brickClad: 'Tofali za kupamba (face brick)', coralClad: 'Mawe ya matumbawe',
  seamSheet: 'Bati la standing seam', clayTile: 'Vigae vya udongo vya paa', concTile: 'Vigae vya saruji vya paa', stoneCoat: 'Bati la vigae (stone-coated)',
  porcelain: 'Vigae vya porcelain (600 × 1200)', terrazzo: 'Sakafu ya terrazzo', marbleFloor: 'Marumaru ya sakafu', woodFloor: 'Sakafu ya mbao', herringFloor: 'Sakafu ya mbao (herringbone)',
  vinyl: 'Sakafu ya vinyl (SPC)', carpet: 'Zulia la sakafu', decking: 'Mbao za deki',
}
export const SW_UNIT: Record<string, string> = { bag: 'mifuko', 'm³': 'm³', nr: 'pcs', 'm²': 'm²', m: 'mita', kg: 'kilo', bucket: 'ndoo', set: 'seti', day: 'siku' }

/** the kind of shop each is bought from: a request goes to one kind at a time */
export type Shop = 'hardware' | 'blocks' | 'quarry' | 'tiles' | 'aluminium' | 'carpentry' | 'contractor'
export const SHOP_OF: Record<PriceKey, Shop> = {
  cement: 'hardware', rebar: 'hardware', mesh: 'hardware', dpm: 'hardware', sheet: 'hardware', ridge: 'hardware', gutter: 'hardware', emulsion: 'hardware', weathercoat: 'hardware', membrane: 'hardware', grille: 'hardware',
  sand: 'quarry', aggregate: 'quarry', hardcore: 'quarry', stone: 'quarry',
  block100: 'blocks', block125: 'blocks', block150: 'blocks', block200: 'blocks', brick: 'blocks',
  floorTile: 'tiles', wallTile: 'tiles', adhesive: 'tiles', skirting: 'tiles', sanitary: 'tiles', sink: 'tiles',
  winCasement: 'aluminium', winSliding: 'aluminium', winFixed: 'aluminium', winLouvre: 'aluminium', doorSliding: 'aluminium',
  doorInt: 'carpentry', doorExt: 'carpentry', doorDouble: 'carpentry', trusses: 'carpentry', fascia: 'carpentry', formwork: 'carpentry',
  ceiling: 'contractor', gypsumWall: 'contractor', electrical: 'contractor', plumbing: 'contractor', fundi: 'contractor', helper: 'contractor',
  textureCoat: 'contractor', stoneClad: 'quarry', timberClad: 'carpentry', brickClad: 'blocks', concSeal: 'contractor', coralClad: 'quarry',
  seamSheet: 'hardware', clayTile: 'hardware', concTile: 'hardware', stoneCoat: 'hardware',
  porcelain: 'tiles', terrazzo: 'contractor', marbleFloor: 'tiles', woodFloor: 'carpentry', herringFloor: 'carpentry', vinyl: 'tiles', polishConc: 'contractor', carpet: 'tiles', decking: 'carpentry',
}
export const SHOPS: [Shop, string][] = [['hardware', 'Hardware'], ['blocks', 'Block yard'], ['quarry', 'Sand and aggregate'], ['tiles', 'Tiles and sanitary'], ['aluminium', 'Aluminium windows'], ['carpentry', 'Carpentry'], ['contractor', 'Sub-contractors']]
