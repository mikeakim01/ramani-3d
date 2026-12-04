/**
 * The Cost panel: the bill of quantities for the project, its materials, the price list and
 * the settings, all editable. Every change is saved with the project (and undoable); the
 * bill downloads as a PDF or as a CSV that Excel opens.
 */
import type { Project } from '../model'
import { PRICES, PRICES_AS_OF, pricesOf, type PriceKey } from './prices'
import { BOQ_DEFAULTS, boqCsv, buildBoq, tzs, type BoqSettings } from './boq'
import { boqPdf } from './pdf'

export interface CostHost {
  project(): Project
  commit(label: string): void
  save(name: string, blob: Blob): Promise<string>
  status(text: string): void
  slug(): string
}

type Tab = 'bill' | 'materials' | 'prices' | 'settings'

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

export function openCost(host: CostHost) {
  document.getElementById('boqDlg')?.remove()
  let tab: Tab = 'bill'
  const m = el('div', 'modal')
  m.id = 'boqDlg'
  const card = el('div', 'sheet-card boq-card')
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-modal', 'true')
  card.setAttribute('aria-labelledby', 'boqTitle')
  const h = el('h2', '', 'Cost estimate')
  h.id = 'boqTitle'
  const lead = el('p', 'mute', `A bill of quantities measured from every floor of the model, priced for Dar es Salaam in shillings (prices of ${PRICES_AS_OF}). Change any price or rate: it is saved with the project, and every amount follows.`)
  const sum = el('div', 'boq-sum')
  const tabs = el('div', 'boq-tabs')
  tabs.setAttribute('role', 'tablist')
  const body = el('div', 'boq-body')
  const row = el('div', 'row')
  const close = el('button', 'btn-line', 'Close') as HTMLButtonElement
  const csv = el('button', 'btn-line', 'CSV for Excel') as HTMLButtonElement
  const pdf = el('button', 'btn-red', 'PDF') as HTMLButtonElement
  for (const b of [close, csv, pdf]) b.type = 'button'
  csv.id = 'boqCsv'; pdf.id = 'boqPdf'
  row.append(close, csv, pdf)
  card.append(h, lead, sum, tabs, body, row)
  m.append(card)
  document.body.append(m)

  const P = () => host.project()
  const settings = (): BoqSettings => (P().boq ??= {})
  const change = (label: string, fn: (s: BoqSettings) => void) => { fn(settings()); host.commit(`Cost: ${label}`); render() }

  const TABS: [Tab, string][] = [['bill', 'Bill of quantities'], ['materials', 'Materials'], ['prices', 'Price list'], ['settings', 'Settings']]
  function render() {
    const b = buildBoq(P(), P().boq)
    sum.replaceChildren()
    const fig = (label: string, value: string, big = false) => { const d = el('div', `boq-fig${big ? ' big' : ''}`); d.append(el('span', '', label), el('b', '', value)); return d }
    sum.append(fig(`Total${b.settings.vat ? ' with VAT' : ', VAT not included'}`, `TZS ${tzs(b.total)}`, true), fig('Per m² of floor', `TZS ${tzs(b.perM2)}`), fig('Gross floor area', `${b.gfa} m²`), fig('Measured work', `TZS ${tzs(b.measured)}`))
    tabs.replaceChildren(...TABS.map(([id, label]) => {
      const t = el('button', id === tab ? 'on' : '', label) as HTMLButtonElement
      t.type = 'button'
      t.setAttribute('role', 'tab')
      t.setAttribute('aria-selected', String(id === tab))
      t.dataset.tab = id
      t.onclick = () => { tab = id; render() }
      return t
    }))
    body.replaceChildren()
    const table = el('table', 'boq-table')
    const tr = (cells: (string | HTMLElement)[], cls = '') => {
      const r = el('tr', cls)
      for (const c of cells) { const td = el('td'); if (typeof c === 'string') td.textContent = c; else td.append(c); r.append(td) }
      table.append(r)
      return r
    }
    const head = (cells: string[]) => { const r = el('tr'); for (const c of cells) r.append(el('th', '', c)); const th = el('thead'); th.append(r); table.append(th) }
    const num = (v: number, onSet: (n: number) => void, label: string) => {
      const i = document.createElement('input')
      i.type = 'number'; i.min = '0'; i.step = 'any'; i.value = String(v)
      i.setAttribute('aria-label', label)
      i.onchange = () => { const n = parseFloat(i.value); if (isFinite(n) && n >= 0) onSet(n) }
      return i
    }
    const reset = (title: string, fn: () => void) => { const x = el('button', 'boq-reset', '↺') as HTMLButtonElement; x.type = 'button'; x.title = title; x.setAttribute('aria-label', title); x.onclick = fn; return x }

    if (tab === 'bill') {
      head(['Item', 'Description', 'Unit', 'Qty', 'Rate (TZS)', 'Amount (TZS)'])
      for (const s of b.sections) {
        tr([s.id, s.title], 'sec').lastElementChild!.setAttribute('colspan', '5')
        for (const it of s.items) {
          const rate = el('span', 'boq-rate')
          rate.append(num(it.rate, (n) => change(`rate ${it.code}`, (st) => { (st.rates ??= {})[it.code] = n }), `Rate for ${it.code}`))
          if (it.own) rate.append(reset('Back to the rate from the price list', () => change(`rate ${it.code}`, (st) => { delete st.rates![it.code] })))
          const r = tr([it.code, it.description, it.unit, it.unit === 'nr' || it.unit === 'set' ? String(it.qty) : it.qty.toFixed(2), rate, tzs(it.amount)], it.own ? 'own' : '')
          r.dataset.code = it.code
        }
        tr(['', `Total ${s.title}`, '', '', '', tzs(s.total)], 'tot')
      }
      tr(['', 'Measured work', '', '', '', tzs(b.measured)], 'tot')
      tr(['', `Preliminaries ${b.settings.prelims}%`, '', '', '', tzs(b.prelims)])
      tr(['', `Contingency ${b.settings.contingency}%`, '', '', '', tzs(b.contingency)])
      if (b.settings.vat) tr(['', 'VAT 18%', '', '', '', tzs(b.vat)])
      tr(['', 'TOTAL', '', '', '', tzs(b.total)], 'grand')
      body.append(table, el('p', 'mute boq-note', 'Not included: land, permits, professional fees, external works (fence, paving, septic tank, water tank) and connection charges. Foundations assume strip footings on firm ground: have a structural engineer confirm them for the site.'))
    } else if (tab === 'materials') {
      table.classList.add('boq-mats')
      head(['Material', 'Quantity', 'To order', 'Cost (TZS)'])
      for (const mt of b.materials) tr([mt.label, `${mt.qty.toLocaleString('en-US')} ${mt.unit}`, mt.note, tzs(mt.cost)])
      tr(['Skilled labour (fundi)', `${b.labour.fundi} days`, '', ''])
      tr(['Labourers', `${b.labour.helper} days`, '', ''])
      body.append(table, el('p', 'mute boq-note', 'From the items priced from the price list, with wastage. Items with their own rate are left out.'))
    } else if (tab === 'prices') {
      const pr = pricesOf(P().boq?.prices)
      table.classList.add('boq-prices')
      head(['Price', 'Unit', 'TZS', 'Where it comes from'])
      let group = ''
      for (const it of PRICES) {
        if (it.group !== group) { group = it.group; tr([group], 'sec').lastElementChild!.setAttribute('colspan', '4') }
        const own = P().boq?.prices?.[it.key] !== undefined
        const cell = el('span', 'boq-rate')
        cell.append(num(pr[it.key], (n) => change(it.label.toLowerCase(), (st) => { (st.prices ??= {})[it.key as PriceKey] = n }), it.label))
        if (own) cell.append(reset(`Back to TZS ${tzs(it.rate)}`, () => change(it.label.toLowerCase(), (st) => { delete st.prices![it.key] })))
        const r = tr([it.label, it.unit, cell, own ? `Your price (list: ${tzs(it.rate)})` : it.basis], own ? 'own' : '')
        r.dataset.price = it.key
      }
      body.append(table)
    } else {
      const st = { ...BOQ_DEFAULTS, ...P().boq }
      const grid = el('div', 'draw-grid')
      const fld = (label: string, input: HTMLElement) => { const l = el('label', 'fld'); l.append(el('span', '', label), input); return l }
      grid.append(
        fld('Preliminaries and general items (%)', num(st.prelims, (n) => change('preliminaries', (s) => { s.prelims = n }), 'Preliminaries percent')),
        fld('Contingency (%)', num(st.contingency, (n) => change('contingency', (s) => { s.contingency = n }), 'Contingency percent')),
        fld('Strip footing width (m)', num(st.footingWidth, (n) => change('footing width', (s) => { s.footingWidth = n }), 'Footing width')),
        fld('Foundation depth below ground (m)', num(st.digDepth, (n) => change('foundation depth', (s) => { s.digDepth = n }), 'Foundation depth')),
      )
      const vat = document.createElement('input')
      vat.type = 'checkbox'; vat.checked = !!st.vat; vat.name = 'vat'
      vat.onchange = () => change(vat.checked ? 'add VAT' : 'no VAT', (s) => { s.vat = vat.checked })
      const vl = el('label', 'boq-check'); vl.append(vat, ' Add VAT at 18% (a VAT-registered contractor charges it)')
      const all = el('button', 'btn-line sm', 'Put every price and rate back to the list') as HTMLButtonElement
      all.type = 'button'
      all.onclick = () => change('reset prices', (s) => { delete s.prices; delete s.rates })
      body.append(grid, vl, all)
    }
  }
  render()

  const shut = () => { m.remove(); document.getElementById('cost')?.focus() }
  close.onclick = shut
  m.onclick = (e) => { if (e.target === m) shut() }
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); shut() } })
  csv.onclick = async () => {
    const text = boqCsv(P(), buildBoq(P(), P().boq))
    const r = await host.save(`${host.slug()}-bill-of-quantities.csv`, new Blob([text], { type: 'text/csv;charset=utf-8' }))
    host.status(r === 'saved' ? 'Bill of quantities (CSV) ready.' : 'The download didn’t go through.')
  }
  pdf.onclick = async () => {
    const sheet = P().sheet ?? {}
    const bytes = boqPdf(P(), buildBoq(P(), P().boq), { client: sheet.client, preparedBy: sheet.drawnBy, settings: P().boq })
    const r = await host.save(`${host.slug()}-bill-of-quantities.pdf`, new Blob([bytes as BlobPart], { type: 'application/pdf' }))
    host.status(r === 'saved' ? 'Bill of quantities (PDF) ready.' : 'The download didn’t go through.')
  }
  ;(tabs.querySelector('button') as HTMLButtonElement | null)?.focus()
  return { refresh: render }
}
