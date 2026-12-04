/**
 * Real prices for the bill: asking suppliers for quotes, reading their replies and price
 * sheets, and the firm's own price book.
 *
 *   - A quote request lists the materials to order, numbered, in Swahili and English, to send
 *     on WhatsApp or by e-mail; the supplier replies "1. 18,500", "2. 1,350" … and the reply
 *     is read back by those numbers.
 *   - A supplier's price sheet (CSV or Excel) is read row by row; each row is matched to a
 *     price by its description (English or Swahili), and can be corrected before use.
 *   - The price book keeps the firm's prices, with their supplier and date, in this browser,
 *     so every new project starts from them.
 */
import { PRICES, SWAHILI, SW_UNIT, priceByKey, type PriceInfo, type PriceKey } from './prices'

// ------------------------------------------------------------------ the request

export interface RequestLine { n: number; k: PriceKey; qty: number; unit: string }

/** the numbered request, in Swahili then English */
export function requestText(lines: RequestLine[], o: { place?: string; from?: string; project?: string } = {}): string {
  const where = o.place ? `${o.place}, Dar es Salaam` : 'Dar es Salaam'
  const num = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10))
  const out = [
    `Habari. Naomba bei ya vifaa vifuatavyo kwa ujenzi wa nyumba, ${where}${o.project ? ` (${o.project})` : ''}, pamoja na usafiri hadi site kama inawezekana.`,
    `Hello. Please quote for the following for a house in ${where}, delivered to site if possible.`,
    '',
  ]
  for (const l of lines) {
    const pr = priceByKey(l.k)
    const en = pr.label.replace(/\s*\([^)]*\)\s*$/, '')
    out.push(`${l.n}. ${SWAHILI[l.k] ?? en} / ${en}: ${num(l.qty)} ${SW_UNIT[l.unit] ?? l.unit}`)
  }
  out.push('', 'Tafadhali jibu kwa namba na bei ya kipimo kimoja (bila jumla), mfano "1. 18,500".', 'Please reply with each number and the price for one unit (not the total), e.g. "1. 18,500".', '', `Asante${o.from ? `, ${o.from}` : ''}.`)
  return out.join('\n')
}

export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`

// ------------------------------------------------------------------ reading prices

/** a money amount as suppliers write it: "18,500", "18 500", "18.500", "TSh 18,500/=", "18.5k", "1.2m" */
export function readAmount(s: string): number | null {
  const m = s.replace(/tsh|tzs|sh\.?|\/=|=/gi, ' ').match(/(\d[\d,.\s]*\d|\d)\s*(k|m|mil|elfu)?\b/i)
  if (!m) return null
  let t = m[1].replace(/\s/g, '')
  const mult = m[2] ? (/^(k|elfu)$/i.test(m[2]) ? 1e3 : 1e6) : 1
  // thousands separators: "18,500", "1.250.000"; a single dot or comma before 1–2 digits is a decimal
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '')
  else t = t.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '')
  const v = parseFloat(t) * mult
  return isFinite(v) && v > 0 ? v : null
}

/** a supplier's reply, by the request's numbers: "1. 18,500", "2) 1350", "3 - 45000 per trip" */
export function readReply(text: string, lines: RequestLine[]): { n: number; k: PriceKey; rate: number; raw: string }[] {
  const out: { n: number; k: PriceKey; rate: number; raw: string }[] = []
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:no\.?\s*)?(\d{1,2})\s*[.)\-:–]\s*(.+)$/i)
    if (!m) continue
    const n = Number(m[1])
    const line = lines.find((l) => l.n === n)
    if (!line) continue
    const rate = priceIn(m[2])
    if (rate !== null && rate >= 10) out.push({ n, k: line.k, rate: convert(line.k, rate, m[2]), raw: raw.trim() })
  }
  return out
}

/**
 * The price in a line of a reply: an amount marked as money (TSh, TZS, /=) if there is one,
 * else the first amount that isn't a size or a quantity (50 kg, 12 mm, Y12, 7 tons, 20 lita, 6").
 */
export function priceIn(line: string): number | null {
  const found: { v: number; money: boolean }[] = []
  const re = /(tsh\.?|tzs|sh\.?)?\s*(\d[\d,.]*(?:\s\d{3})*)\s*(k\b|elfu\b|m\b(?!m)|mil\b)?\s*(\/=|=)?\s*([a-z"]+)?/gi
  for (const x of line.matchAll(re)) {
    const before = line.slice(Math.max(0, (x.index ?? 0) - 1), x.index ?? 0)
    const unit = (x[5] ?? '').toLowerCase()
    const isSize = /^(kg|kgs|kilo|mm|cm|ton|tons|tani|tonnes|lita|litre|liter|l|ltr|pcs|inch|inchi|"|gauge|geji|ft|x)$/.test(unit) || /[yYrR]$/.test(before)
    const v = readAmount(`${x[2]}${x[3] ? ` ${x[3]}` : ''}`)
    if (v === null || isSize) continue
    found.push({ v, money: !!(x[1] || x[4]) })
  }
  const money = found.find((f) => f.money)
  return (money ?? found.find((f) => f.v >= 10))?.v ?? null
}

/** bars quoted each (Y8 … Y20, 12 m long) become prices per kilo */
const BAR_KG: Record<string, number> = { '8': 4.74, '10': 7.4, '12': 10.66, '16': 18.96, '20': 29.6 }
function convert(k: PriceKey, rate: number, text: string): number {
  if (k !== 'rebar') return rate
  const d = text.match(/\b(?:y|r|d|mm\s*)?(8|10|12|16|20)\s*(?:mm)?\b/i)
  // a price above 2,000 TZS a kilo is a bar's price
  if (rate > 8000) return Math.round(rate / BAR_KG[d?.[1] ?? '12'])
  return rate
}

// ------------------------------------------------------------------ matching a description to a price

const WORDS: [PriceKey, RegExp][] = [
  ['block100', /\b(block|tofali|matofali)\b.*\b(4|100)\s*("|inch|inchi|mm)?\b|\b(4|100)\s*("|inch|inchi|mm).*\b(block|tofali)/i],
  ['block125', /\b(block|tofali|matofali)\b.*\b(5|125)\s*("|inch|inchi|mm)?\b|\b(5|125)\s*("|inch|inchi|mm).*\b(block|tofali)/i],
  ['block150', /\b(block|tofali|matofali)\b.*\b(6|150)\s*("|inch|inchi|mm)?\b|\b(6|150)\s*("|inch|inchi|mm).*\b(block|tofali)/i],
  ['block200', /\b(block|tofali|matofali)\b.*\b(8|200)\s*("|inch|inchi|mm)?\b|\b(8|200)\s*("|inch|inchi|mm).*\b(block|tofali)/i],
  ['brick', /\bbrick|tofali la kuchoma|kuchoma/i],
  ['cement', /\bcement|saruji|simenti|\bopc\b|32\.5|42\.5/i],
  ['sand', /\bsand\b|mchanga/i],
  ['aggregate', /aggregate|kokoto|ballast|gravel/i],
  ['hardcore', /hardcore|mawe ya kujazia/i],
  ['stone', /dressed stone|walling stone|mawe ya kujengea/i],
  ['rebar', /\brebar|nondo(?! za dirisha)|\by(8|10|12|16|20)\b|deformed bar|reinforc/i],
  ['mesh', /\bbrc\b|mesh|a142/i],
  ['dpm', /\bdpm\b|polythene|nailoni|damp/i],
  ['formwork', /formwork|plywood|kenchi ya slab/i],
  ['ridge', /ridge|kofia/i],
  ['sheet', /roofing sheet|iron sheet|\bbati\b|\bit ?[45]\b|gauge|geji|versatile|msouth|box profile|corrugated/i],
  ['trusses', /truss|kenchi|purlin|papi|rafter/i],
  ['fascia', /fascia|barge/i],
  ['gutter', /gutter|mfereji|downpipe/i],
  ['membrane', /membrane|waterproof|torch/i],
  ['wallTile', /wall til|vigae vya ukut/i],
  ['floorTile', /floor til|\btiles?\b|vigae|porcelain|ceramic/i],
  ['adhesive', /adhesive|gundi|grout|tile cem/i],
  ['skirting', /skirting/i],
  ['weathercoat', /weather|rangi ya nje|exterior paint|external paint/i],
  ['emulsion', /emulsion|rangi|\bpaint\b|silk|vinyl matt/i],
  ['ceiling', /ceiling|dari/i],
  ['gypsumWall', /partition|drywall|gypsum wall/i],
  ['doorDouble', /double door|milango miwili/i],
  ['doorSliding', /sliding door/i],
  ['doorExt', /external door|steel door|security door|mlango wa (nje|chuma)/i],
  ['doorInt', /internal door|flush door|mlango wa ndani|\bdoors?\b|mlango/i],
  ['winSliding', /sliding window|dirisha la kuteleza/i],
  ['winLouvre', /louv(re|er)/i],
  ['winFixed', /fixed (window|glass)/i],
  ['winCasement', /casement|window|dirisha/i],
  ['grille', /grill|burglar/i],
  ['sanitary', /\bwc\b|toilet|choo|water closet|sanitary/i],
  ['sink', /\bsink|sinki/i],
  ['electrical', /electric|wiring|umeme/i],
  ['plumbing', /plumbing|mabomba/i],
  ['helper', /labourer|labour(?!.*skill)|msaidizi|kibarua/i],
  ['fundi', /\bfundi|mason|skilled/i],
]

/** the price a supplier's description most likely means */
export function matchItem(text: string): PriceKey | null {
  for (const [k, re] of WORDS) if (re.test(text)) return k
  return null
}

// ------------------------------------------------------------------ price sheets

/** a CSV file as rows of cells (quotes, commas or semicolons, a BOM) */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\ufeff/, '')
  const sep = (t.split('\n')[0].match(/;/g)?.length ?? 0) > (t.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c; continue }
    if (c === '"') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((x) => x.trim()))
}

export interface SheetRow { text: string; unit: string; rate: number; k: PriceKey | null }

/**
 * Rows of a price sheet: the description, unit and price columns are found from a header
 * (item / description / maelezo / bidhaa, unit / kipimo, price / bei / rate) or, without one,
 * the first column with words and the last column with a price.
 */
export function readSheet(rows: (string | number | null | undefined)[][]): SheetRow[] {
  const cells = rows.map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c).trim())))
  let head = -1, cText = -1, cUnit = -1, cRate = -1
  for (let i = 0; i < Math.min(cells.length, 15) && head < 0; i++) {
    const r = cells[i].map((c) => c.toLowerCase())
    const t = r.findIndex((c) => /^(item|items|description|material|materials|maelezo|bidhaa|kifaa|vifaa|product|name|jina)\b/.test(c))
    const p = r.findIndex((c) => /(price|bei|rate|cost|gharama|amount|tzs|tsh)/.test(c) && !/total|jumla/.test(c))
    if (t >= 0 && p >= 0) { head = i; cText = t; cRate = p; cUnit = r.findIndex((c) => /^(unit|units|kipimo|uom|per)\b/.test(c)) }
  }
  const out: SheetRow[] = []
  for (const r of cells.slice(head + 1)) {
    let text = cText >= 0 ? r[cText] : r.find((c) => /[a-z]{3}/i.test(c)) ?? ''
    let rate: number | null = null
    if (cRate >= 0) rate = readAmount(r[cRate] ?? '')
    else for (let j = r.length - 1; j >= 0 && rate === null; j--) if (r[j] !== text) rate = readAmount(r[j])
    if (!text || rate === null || rate < 10) continue
    text = text.replace(/\s+/g, ' ')
    const k = matchItem(text)
    out.push({ text, unit: cUnit >= 0 ? r[cUnit] ?? '' : '', rate: k ? convert(k, rate, `${text} ${cUnit >= 0 ? r[cUnit] : ''}`) : rate, k })
  }
  return out
}

/** an Excel or CSV file as rows */
export async function readPriceFile(file: File): Promise<SheetRow[]> {
  if (/\.xlsx?$/i.test(file.name) || file.type.includes('spreadsheet')) {
    const { readSheet: readFirstSheet } = await import('read-excel-file/browser')
    const data = await readFirstSheet(file)
    return readSheet(data.map((r) => r.map((c) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)))))
  }
  return readSheet(parseCsv(await file.text()))
}

// ------------------------------------------------------------------ the price book (in this browser)

export interface BookEntry extends PriceInfo { rate: number }
export type PriceBook = Partial<Record<PriceKey, BookEntry>>
const BOOK = 'ramani.priceBook.v1'

export function loadBook(): PriceBook {
  try {
    const raw = JSON.parse(localStorage.getItem(BOOK) ?? '{}') as PriceBook
    const known = new Set(PRICES.map((p) => p.key))
    return Object.fromEntries(Object.entries(raw).filter(([k, v]) => known.has(k as PriceKey) && v && v.rate > 0)) as PriceBook
  } catch { return {} }
}
export function saveBook(b: PriceBook) {
  try { localStorage.setItem(BOOK, JSON.stringify(b)); return true } catch { return false }
}
/** add prices to the book: a newer price replaces an older one */
export function addToBook(entries: PriceBook): PriceBook {
  const b = loadBook()
  for (const [k, e] of Object.entries(entries) as [PriceKey, BookEntry][]) if (!b[k] || b[k]!.date <= e.date) b[k] = e
  saveBook(b)
  return b
}
