/**
 * The bill of quantities as an A4 PDF: a cover summary, the bill by section with page
 * totals carried forward, the collection (summary) with preliminaries, contingency and VAT,
 * then the materials and labour schedule and the price basis.
 */
import type { Project } from '../model'
import { Page, pdfFile } from '../drawing/pdf'
import { PRICES, PRICES_AS_OF, pricesOf } from './prices'
import { tzs, type Boq, type BoqSettings } from './boq'

const W = 210, H = 297, M = 15
// columns: item, description, unit, qty, rate, amount (right edges for numbers)
const C = { item: M, desc: M + 13, unit: 128, qty: 148, rate: 171, amount: W - M }
const SIZE = 2.3, LINE = 4.2

function wrap(pg: Page, s: string, size: number, w: number, bold = false): string[] {
  const out: string[] = []
  let line = ''
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${word}` : word
    if (pg.measure(t, size, bold) > w && line) { out.push(line); line = word } else line = t
  }
  if (line) out.push(line)
  return out
}

export function boqPdf(p: Project, b: Boq, o: { client?: string; preparedBy?: string; date?: string; settings?: BoqSettings } = {}): Uint8Array {
  const pages: Page[] = []
  const date = o.date ?? new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  let pg!: Page, y = 0
  const head = (title: string) => {
    pg = new Page(W, H)
    pages.push(pg)
    pg.text({ x: M, y: M + 4 }, p.name.toUpperCase(), 3.2, { bold: true })
    pg.text({ x: W - M, y: M + 4 }, title, 2.6, { align: 'right', bold: true })
    pg.text({ x: M, y: M + 9 }, [o.client ? `Client: ${o.client}` : '', `Prices in Tanzanian shillings (TZS), Dar es Salaam, ${PRICES_AS_OF}`].filter(Boolean).join('   ·   '), 2, { color: [0.35, 0.35, 0.35] })
    pg.pen(0.4).line({ x: M, y: M + 11.5 }, { x: W - M, y: M + 11.5 })
    y = M + 18
  }
  const tableHead = () => {
    pg.text({ x: C.item, y }, 'ITEM', 1.9, { bold: true })
    pg.text({ x: C.desc, y }, 'DESCRIPTION', 1.9, { bold: true })
    pg.text({ x: C.unit, y }, 'UNIT', 1.9, { bold: true })
    pg.text({ x: C.qty, y }, 'QTY', 1.9, { bold: true, align: 'right' })
    pg.text({ x: C.rate, y }, 'RATE', 1.9, { bold: true, align: 'right' })
    pg.text({ x: C.amount, y }, 'AMOUNT', 1.9, { bold: true, align: 'right' })
    pg.pen(0.2).line({ x: M, y: y + 1.5 }, { x: W - M, y: y + 1.5 })
    y += LINE + 1.5
  }
  const foot = () => {
    pg.pen(0.2).line({ x: M, y: H - M - 4 }, { x: W - M, y: H - M - 4 })
    pg.text({ x: M, y: H - M }, `Bill of quantities  ·  ${date}${o.preparedBy ? `  ·  prepared by ${o.preparedBy}` : ''}`, 1.8, { color: [0.4, 0.4, 0.4] })
  }

  // ---- the bill, a section after another; a page total carried to the next
  head('BILL OF QUANTITIES')
  const intro = wrap(pg, 'Quantities measured from the drawings by Ramani 3D. Rates are built from the price list at the end and include labour; they are a guide for budgeting and tendering, to be checked against suppliers’ and contractors’ quotations.', 2, W - 2 * M)
  intro.forEach((l, i) => pg.text({ x: M, y: y + i * 3.4 }, l, 2, { color: [0.3, 0.3, 0.3] }))
  y += intro.length * 3.4 + 4
  tableHead()
  let carried = 0
  const pageEnd = H - M - 14
  const newPage = () => {
    // carry the page total forward
    pg.pen(0.2).line({ x: C.rate - 20, y: y - 2 }, { x: W - M, y: y - 2 })
    pg.text({ x: C.desc, y: y + 1.5 }, 'Carried forward', SIZE, { bold: true })
    pg.text({ x: C.amount, y: y + 1.5 }, tzs(carried), SIZE, { bold: true, align: 'right' })
    foot()
    head('BILL OF QUANTITIES')
    tableHead()
    pg.text({ x: C.desc, y }, 'Brought forward', SIZE, { bold: true })
    pg.text({ x: C.amount, y }, tzs(carried), SIZE, { bold: true, align: 'right' })
    y += LINE + 1
  }
  for (const s of b.sections) {
    if (y + LINE * 4 > pageEnd) newPage()
    y += 1.5
    pg.text({ x: C.item, y }, s.id, 2.6, { bold: true })
    pg.text({ x: C.desc, y }, s.title.toUpperCase(), 2.6, { bold: true })
    y += LINE + 1
    for (const it of s.items) {
      const lines = wrap(pg, it.description, SIZE, C.unit - C.desc - 4)
      if (y + lines.length * LINE > pageEnd) newPage()
      pg.text({ x: C.item, y }, it.code, SIZE)
      lines.forEach((l, i) => pg.text({ x: C.desc, y: y + i * LINE }, l, SIZE))
      const ly = y + (lines.length - 1) * LINE
      pg.text({ x: C.unit, y: ly }, it.unit, SIZE)
      pg.text({ x: C.qty, y: ly }, it.unit === 'nr' || it.unit === 'set' ? String(it.qty) : it.qty.toFixed(2), SIZE, { align: 'right' })
      pg.text({ x: C.rate, y: ly }, tzs(it.rate) + (it.own ? '*' : ''), SIZE, { align: 'right' })
      pg.text({ x: C.amount, y: ly }, tzs(it.amount), SIZE, { align: 'right' })
      carried += it.amount
      y += lines.length * LINE + 1.2
    }
    pg.pen(0.2).line({ x: C.rate - 20, y: y - 2 }, { x: W - M, y: y - 2 })
    pg.text({ x: C.desc, y: y + 1.5 }, `Total ${s.title} to collection`, SIZE, { bold: true })
    pg.text({ x: C.amount, y: y + 1.5 }, tzs(s.total), SIZE, { bold: true, align: 'right' })
    y += LINE + 4
  }
  if (b.sections.some((s) => s.items.some((i) => i.own))) {
    pg.text({ x: C.desc, y }, '* rate set for this project', 1.8, { color: [0.35, 0.35, 0.35] })
    y += LINE
  }
  foot()

  // ---- collection
  head('COLLECTION')
  pg.text({ x: M, y }, 'SUMMARY', 3, { bold: true })
  y += LINE * 2
  for (const s of b.sections) {
    pg.text({ x: C.item, y }, s.id, 2.6)
    pg.text({ x: C.desc, y }, s.title, 2.6)
    pg.text({ x: C.amount, y }, tzs(s.total), 2.6, { align: 'right' })
    y += LINE + 1
  }
  const row = (label: string, v: number, bold = false, rule = false) => {
    if (rule) { pg.pen(0.3).line({ x: C.rate - 20, y: y - 4 }, { x: W - M, y: y - 4 }) }
    pg.text({ x: C.desc, y }, label, 2.6, { bold })
    pg.text({ x: C.amount, y }, tzs(v), 2.6, { bold, align: 'right' })
    y += LINE + 1.5
  }
  y += 3
  row('Measured work', b.measured, true, true)
  row(`Preliminaries and general items, ${b.settings.prelims}%`, b.prelims)
  row(`Contingency, ${b.settings.contingency}%`, b.contingency)
  if (b.settings.vat) row('VAT 18%', b.vat)
  row(`TOTAL${b.settings.vat ? ' including VAT' : ' (VAT not included)'}`, b.total, true, true)
  pg.pen(0.3).line({ x: C.rate - 20, y: y - 3.4 }, { x: W - M, y: y - 3.4 })
  pg.pen(0.3).line({ x: C.rate - 20, y: y - 2.6 }, { x: W - M, y: y - 2.6 })
  y += 4
  pg.text({ x: C.desc, y }, `Gross floor area ${b.gfa.toFixed(1)} m²  ·  about TZS ${tzs(b.perM2)} per m²`, 2.4)
  y += LINE + 1
  pg.text({ x: C.desc, y }, `Likely between TZS ${tzs(b.range.low)} and TZS ${tzs(b.range.high)}`, 2.4, { bold: true })
  y += LINE
  const pc = (v: number) => `${Math.round(v * 100)}%`
  pg.text({ x: C.desc, y }, `Priced from suppliers' quotes and price sheets ${pc(b.sources.quote)}, prices entered ${pc(b.sources.own)}, published figures ${pc(b.sources.published)}, estimates ${pc(b.sources.estimate)}.`, 2.1, { color: [0.3, 0.3, 0.3] })
  y += LINE * 2
  const words = wrap(pg, 'Not included: land, survey and permits, professional fees, site clearance and external works (fence, gate, paving, septic tank or soak pit, water tank), connection charges and loose furniture. Foundations are assumed as strip footings on firm ground; a structural engineer should confirm them, and the reinforcement, for this site.', 2.1, W - 2 * M - 13)
  words.forEach((l, i) => pg.text({ x: C.desc, y: y + i * 3.6 }, l, 2.1, { color: [0.3, 0.3, 0.3] }))
  foot()

  // ---- materials, labour and the price basis
  head('MATERIALS AND PRICES')
  pg.text({ x: M, y }, 'MATERIALS TO ORDER (from items priced from the list; wastage allowed)', 2.6, { bold: true })
  y += LINE * 1.6
  for (const mt of b.materials) {
    if (y > pageEnd) { foot(); head('MATERIALS AND PRICES') }
    const lab = wrap(pg, mt.label, SIZE, 92)[0]
    pg.text({ x: M, y }, lab, SIZE)
    pg.text({ x: 128, y }, `${mt.qty.toLocaleString('en-US')} ${mt.unit}`, SIZE, { align: 'right' })
    pg.text({ x: 132, y }, mt.note, 1.9, { color: [0.35, 0.35, 0.35] })
    pg.text({ x: W - M, y }, tzs(mt.cost), SIZE, { align: 'right' })
    y += LINE
  }
  pg.text({ x: M, y }, 'Skilled labour (fundi)', SIZE); pg.text({ x: 128, y }, `${b.labour.fundi} days`, SIZE, { align: 'right' }); y += LINE
  pg.text({ x: M, y }, 'Labourers', SIZE); pg.text({ x: 128, y }, `${b.labour.helper} days`, SIZE, { align: 'right' }); y += LINE * 2
  if (y > pageEnd - 30) { foot(); head('MATERIALS AND PRICES') }
  pg.text({ x: M, y }, 'PRICE LIST USED', 2.6, { bold: true })
  y += LINE * 1.6
  const pr = pricesOf(o.settings?.prices)
  for (const it of PRICES) {
    const info = o.settings?.priceInfo?.[it.key]
    const basis = wrap(pg, info ? `${info.kind === 'quote' ? 'Quote from' : info.kind === 'import' ? 'Price sheet:' : 'Entered by'} ${info.source}, ${info.date}` : o.settings?.prices?.[it.key] !== undefined ? 'Entered for this project' : it.basis, 1.8, 62)
    if (y + basis.length * 3 > pageEnd) { foot(); head('MATERIALS AND PRICES') }
    pg.text({ x: M, y }, wrap(pg, it.label, 2.1, 88)[0], 2.1)
    pg.text({ x: 128, y }, `${tzs(pr[it.key])} / ${it.unit}${pr[it.key] !== it.rate ? '*' : ''}`, 2.1, { align: 'right' })
    basis.forEach((l, i) => pg.text({ x: 132, y: y + i * 3 }, l, 1.8, { color: [0.35, 0.35, 0.35] }))
    y += Math.max(LINE, basis.length * 3 + 1)
  }
  foot()
  // page numbers
  pages.forEach((q, i) => q.text({ x: W - M, y: H - M }, `Page ${i + 1} of ${pages.length}`, 1.8, { align: 'right', color: [0.4, 0.4, 0.4] }))
  return pdfFile(pages, { title: `${p.name} — bill of quantities`, author: o.preparedBy ?? '', subject: 'Bill of quantities' })
}
