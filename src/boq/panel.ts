/**
 * The Cost panel: the bill of quantities for the project, its materials, the price list and
 * the settings, all editable. Every change is saved with the project (and undoable); the
 * bill downloads as a PDF or as a CSV that Excel opens.
 */
import type { Project } from '../model'
import { PRICES, PRICES_AS_OF, SHOPS, SHOP_OF, STALE_DAYS, ageDays, pricesOf, uncertainty, type PriceInfo, type PriceKey, type Shop } from './prices'
import { addToBook, loadBook, readPriceFile, readReply, requestText, whatsappLink, type PriceBook, type RequestLine } from './quotes'
import { siteOf } from '../rules/rules'
import { BOQ_DEFAULTS, boqCsv, buildBoq, tzs, type BoqSettings } from './boq'
import { boqPdf } from './pdf'

export interface CostHost {
  project(): Project
  commit(label: string): void
  save(name: string, blob: Blob): Promise<string>
  status(text: string): void
  slug(): string
}

type Tab = 'bill' | 'materials' | 'prices' | 'quotes' | 'settings'
/** prices read from a reply or a price sheet, to check before using */
interface Review { kind: 'quote' | 'import'; source: string; date: string; rows: { text: string; k: PriceKey | null; rate: number; use: boolean }[] }
const today = () => new Date().toISOString().slice(0, 10)

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

/** shillings in millions, briefly: "98.2M" */
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : tzs(v))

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

  const TABS: [Tab, string][] = [['bill', 'Bill of quantities'], ['materials', 'Materials'], ['prices', 'Price list'], ['quotes', 'Quotes'], ['settings', 'Settings']]
  let review: Review | null = null
  let shop: Shop = 'hardware'
  const picked = new Set<PriceKey>()
  let notice = ''

  // a project with no prices of its own starts from the firm's price book
  const book0 = loadBook()
  if (!P().boq?.prices && Object.keys(book0).length) {
    const st = settings()
    st.prices = {}; st.priceInfo = {}
    for (const [k, e] of Object.entries(book0) as [PriceKey, PriceBook[PriceKey]][]) { st.prices[k] = e!.rate; st.priceInfo[k] = { date: e!.date, source: e!.source, kind: e!.kind } }
    host.commit('Cost: prices from my price book')
    notice = `Priced from your price book (${Object.keys(book0).length} prices).`
  }
  /** set prices with where they came from */
  const setPrices = (label: string, entries: [PriceKey, number, PriceInfo][], toBook: boolean) => {
    change(label, (st) => { for (const [k, r, info] of entries) { (st.prices ??= {})[k] = r; (st.priceInfo ??= {})[k] = info } })
    if (toBook) addToBook(Object.fromEntries(entries.map(([k, r, info]) => [k, { rate: r, ...info }])))
  }
  function render() {
    const b = buildBoq(P(), P().boq)
    sum.replaceChildren()
    const fig = (label: string, value: string, big = false) => { const d = el('div', `boq-fig${big ? ' big' : ''}`); d.append(el('span', '', label), el('b', '', value)); return d }
    const pc = (v: number) => `${Math.round(v * 100)}%`
    sum.append(
      fig(`Total${b.settings.vat ? ' with VAT' : ', VAT not included'}`, `TZS ${tzs(b.total)}`, true),
      fig('Likely between', `${short(b.range.low)} – ${short(b.range.high)}`),
      fig('Per m² of floor', `TZS ${tzs(b.perM2)}`),
      fig('Priced from quotes', pc(b.sources.quote)),
    )
    const sure = el('p', `mute boq-sure${b.sources.estimate > 0.4 ? ' warn' : ''}`)
    sure.id = 'boqSure'
    sure.textContent = `${notice ? `${notice} ` : ''}Quotes and price sheets ${pc(b.sources.quote)}, prices you entered ${pc(b.sources.own)}, published figures ${pc(b.sources.published)}, estimates ${pc(b.sources.estimate)} of the measured work.${b.old.length ? ` ${b.old.length} price${b.old.length === 1 ? ' is' : 's are'} over three months old.` : ''}${b.sources.estimate > 0.4 ? ' Ask suppliers for quotes (Quotes tab) to narrow the range.' : ''}`
    sum.append(sure)
    notice = ''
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
      const book = loadBook()
      const nb = Object.keys(book).length
      const bar = el('div', 'boq-bookbar')
      const latest = Object.values(book).map((e) => e!.date).sort().pop()
      bar.append(el('span', 'mute', nb ? `Your price book: ${nb} price${nb === 1 ? '' : 's'}, latest ${latest}. New projects start from it.` : 'Your price book is empty: save this project’s prices to it, and new projects start from them.'))
      const save = el('button', 'btn-line sm', 'Save these prices to my price book') as HTMLButtonElement
      save.type = 'button'; save.id = 'bookSave'
      save.disabled = !P().boq?.prices || !Object.keys(P().boq!.prices!).length
      save.onclick = () => {
        const st = P().boq!
        addToBook(Object.fromEntries(Object.entries(st.prices!).map(([k, r]) => [k, { rate: r!, ...(st.priceInfo?.[k as PriceKey] ?? { date: today(), source: P().name, kind: 'own' as const }) }])))
        notice = 'Saved to your price book.'
        render()
      }
      const use = el('button', 'btn-line sm', 'Use my price book here') as HTMLButtonElement
      use.type = 'button'; use.id = 'bookUse'; use.disabled = !nb
      use.onclick = () => { setPrices('prices from my price book', (Object.entries(book) as [PriceKey, PriceBook[PriceKey]][]).map(([k, e]) => [k, e!.rate, { date: e!.date, source: e!.source, kind: e!.kind }]), false); notice = 'Prices from your price book.' }
      bar.append(save, use)
      table.classList.add('boq-prices')
      head(['Price', 'Unit', 'TZS', 'Where it comes from', '±'])
      let group = ''
      for (const it of PRICES) {
        if (it.group !== group) { group = it.group; tr([group], 'sec').lastElementChild!.setAttribute('colspan', '5') }
        const own = P().boq?.prices?.[it.key] !== undefined
        const info = P().boq?.priceInfo?.[it.key]
        const cell = el('span', 'boq-rate')
        cell.append(num(pr[it.key], (n) => change(it.label.toLowerCase(), (st) => { (st.prices ??= {})[it.key as PriceKey] = n; (st.priceInfo ??= {})[it.key as PriceKey] = { date: today(), source: 'entered', kind: 'own' } }), it.label))
        if (own) cell.append(reset(`Back to TZS ${tzs(it.rate)}`, () => change(it.label.toLowerCase(), (st) => { delete st.prices![it.key]; if (st.priceInfo) delete st.priceInfo[it.key] })))
        const where = el('span')
        where.textContent = info ? `${info.kind === 'quote' ? 'Quote:' : info.kind === 'import' ? 'Price sheet:' : 'Entered'} ${info.kind === 'own' && info.source === 'entered' ? '' : info.source}, ${info.date} (list: ${tzs(it.rate)})` : own ? `Your price (list: ${tzs(it.rate)})` : it.basis
        if (info && ageDays(info.date) > STALE_DAYS) where.append(' ', el('b', 'boq-old', 'old'))
        const r = tr([it.label, it.unit, cell, where, `${Math.round(uncertainty(it.key, info, own) * 100)}%`], own ? 'own' : '')
        r.dataset.price = it.key
      }
      body.append(bar, table)
    } else if (tab === 'quotes') {
      renderQuotes(b)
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
  /** the Quotes tab: ask suppliers, read a reply, read a price sheet, check and use the prices */
  function renderQuotes(b: ReturnType<typeof buildBoq>) {
    // 1. the request
    const ask = el('section', 'boq-q')
    ask.append(el('h3', 'rules-h', '1. Ask suppliers'), el('p', 'mute boq-note', 'Pick a kind of supplier, tick what to ask about, then send the request on WhatsApp or copy it. It is numbered, in Swahili and English, so the reply can be read back here.'))
    const chips = el('div', 'boq-chips')
    const mats = b.materials.filter((x) => x.k !== 'electrical' && x.k !== 'plumbing')
    for (const [id, label] of SHOPS) {
      const n = mats.filter((x) => SHOP_OF[x.k] === id).length
      if (!n) continue
      const c = el('button', id === shop ? 'on' : '', `${label} (${n})`) as HTMLButtonElement
      c.type = 'button'; c.dataset.shop = id
      c.onclick = () => { shop = id; picked.clear(); render() }
      chips.append(c)
    }
    const list = mats.filter((x) => SHOP_OF[x.k] === shop)
    if (!picked.size) for (const x of list) picked.add(x.k)
    const ul = el('div', 'boq-pick')
    for (const x of list) {
      const l = el('label', 'boq-check')
      const c = document.createElement('input'); c.type = 'checkbox'; c.checked = picked.has(x.k); c.dataset.k = x.k
      c.onchange = () => { if (c.checked) picked.add(x.k); else picked.delete(x.k); text.value = msg() }
      l.append(c, ` ${x.label}: ${x.qty.toLocaleString('en-US')} ${x.unit}`)
      ul.append(l)
    }
    const lines = (): RequestLine[] => list.filter((x) => picked.has(x.k)).map((x, i) => ({ n: i + 1, k: x.k, qty: x.qty, unit: x.unit }))
    const site = siteOf(P())
    const msg = () => requestText(lines(), { place: site.area || undefined, from: site.architect || P().sheet?.drawnBy || undefined, project: P().name })
    const text = document.createElement('textarea'); text.readOnly = true; text.rows = 8; text.className = 'boq-msg'; text.id = 'quoteText'; text.value = msg()
    const keep = () => { const ls = lines(); if (ls.length) { settings().request = { lines: ls, date: today() }; host.commit('Cost: quote request') } }
    const wa = el('a', 'btn-red sm', 'Send on WhatsApp') as HTMLAnchorElement
    wa.target = '_blank'; wa.rel = 'noopener'; wa.id = 'quoteWa'
    wa.onclick = () => { wa.href = whatsappLink(text.value); keep(); notice = 'Request sent: paste the supplier’s reply in 2 below.'; setTimeout(render, 400) }
    wa.href = whatsappLink(text.value)
    const copy = el('button', 'btn-line sm', 'Copy') as HTMLButtonElement
    copy.type = 'button'; copy.id = 'quoteCopy'
    copy.onclick = async () => {
      keep()
      let ok = true
      try { await navigator.clipboard.writeText(text.value) } catch { ok = false }
      notice = ok ? 'Request copied: paste it into WhatsApp, SMS or e-mail, then paste the reply in 2 below.' : 'Select the request and copy it (Ctrl+C).'
      render()
    }
    const row1 = el('div', 'row'); row1.append(copy, wa)
    ask.append(chips, ul, text, row1)

    // 2. a reply, and 3. a price sheet
    const read = el('section', 'boq-q')
    read.append(el('h3', 'rules-h', '2. Read a supplier’s reply'))
    const req = P().boq?.request
    const who = document.createElement('input'); who.type = 'text'; who.placeholder = 'Supplier'; who.name = 'supplier'; who.maxLength = 60
    const when = document.createElement('input'); when.type = 'date'; when.name = 'quoteDate'; when.value = today()
    const reply = document.createElement('textarea'); reply.rows = 5; reply.name = 'reply'; reply.placeholder = '1. 18,500\n2. 45,000\n…'
    const go = el('button', 'btn-line sm', 'Read the prices') as HTMLButtonElement
    go.type = 'button'; go.id = 'replyRead'
    go.onclick = () => {
      const r = P().boq?.request
      if (!r) return
      const got = readReply(reply.value, r.lines)
      review = { kind: 'quote', source: who.value.trim() || 'supplier', date: when.value || today(), rows: got.map((g) => ({ text: g.raw, k: g.k, rate: g.rate, use: true })) }
      render()
      document.getElementById('quoteReview')?.scrollIntoView({ block: 'start' })
    }
    const meta = el('div', 'draw-grid'); const f = (label: string, e: HTMLElement) => { const l = el('label', 'fld'); l.append(el('span', '', label), e); return l }
    meta.append(f('Supplier', who), f('Date of the quote', when))
    read.append(el('p', 'mute boq-note', req ? `Paste the reply to the request of ${req.date} (${req.lines.length} items). Each line starting with a number is read as that item’s price.` : 'Send a request first (above): the reply is read by its numbers.'), meta, reply, go)
    go.disabled = !req

    const sheet = el('section', 'boq-q')
    sheet.append(el('h3', 'rules-h', '3. A supplier’s price sheet'), el('p', 'mute boq-note', 'A CSV or Excel file with a description and a price on each row (and a unit if it has one). Rows are matched to the price list by their words, in English or Swahili; check the matches below before using them.'))
    const file = document.createElement('input'); file.type = 'file'; file.accept = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; file.id = 'priceFile'
    const fileWho = document.createElement('input'); fileWho.type = 'text'; fileWho.placeholder = 'Supplier (the file name if empty)'; fileWho.name = 'sheetSupplier'
    file.onchange = async () => {
      const fl = file.files?.[0]
      if (!fl) return
      try {
        const rows = await readPriceFile(fl)
        review = { kind: 'import', source: fileWho.value.trim() || fl.name.replace(/\.[^.]+$/, ''), date: today(), rows: rows.map((r) => ({ text: `${r.text}${r.unit ? ` (${r.unit})` : ''}`, k: r.k, rate: r.rate, use: r.k !== null })) }
      } catch (e) {
        review = null
        notice = `That file couldn’t be read: ${(e as Error).message}`
      }
      render()
      document.getElementById('quoteReview')?.scrollIntoView({ block: 'start' })
    }
    sheet.append(grid2(fileWho, file))

    const parts: HTMLElement[] = [ask, read, sheet]
    // check and use
    if (review) {
      const rv = review
      const sec = el('section', 'boq-q boq-review')
      sec.id = 'quoteReview'
      sec.append(el('h3', 'rules-h', `Check the prices from ${rv.source} (${rv.date})`))
      if (!rv.rows.length) sec.append(el('p', 'boq-note', 'No prices were found. For a reply, each line should start with the item’s number, e.g. “1. 18,500”.'))
      const t = el('table', 'boq-table boq-rev')
      const hr = el('tr'); for (const c of ['Use', 'Their line', 'Our price', 'TZS', 'Now', 'Change']) hr.append(el('th', '', c))
      const th = el('thead'); th.append(hr); t.append(th)
      const pr = pricesOf(P().boq?.prices)
      rv.rows.forEach((row) => {
        const r = el('tr')
        const use = document.createElement('input'); use.type = 'checkbox'; use.checked = row.use
        use.onchange = () => { row.use = use.checked }
        const sel = document.createElement('select')
        sel.append(new Option('— not used —', ''))
        for (const it of PRICES) sel.append(new Option(`${it.label} (${it.unit})`, it.key))
        sel.value = row.k ?? ''
        sel.onchange = () => { row.k = (sel.value || null) as PriceKey | null; row.use = row.k !== null; render() }
        const rate = document.createElement('input'); rate.type = 'number'; rate.min = '0'; rate.value = String(row.rate)
        rate.onchange = () => { const v = parseFloat(rate.value); if (v > 0) { row.rate = v; render() } }
        const now = row.k ? pr[row.k] : 0
        const diff = row.k && now ? Math.round(((row.rate - now) / now) * 100) : null
        const cells: (string | HTMLElement)[] = [use, row.text, sel, rate, row.k ? tzs(now) : '', diff === null ? '' : `${diff > 0 ? '+' : ''}${diff}%`]
        for (const c of cells) { const td = el('td'); if (typeof c === 'string') td.textContent = c; else td.append(c); r.append(td) }
        if (diff !== null && Math.abs(diff) > 60) r.classList.add('far')
        t.append(r)
      })
      const toBook = document.createElement('input'); toBook.type = 'checkbox'; toBook.checked = true; toBook.name = 'toBook'
      const lb = el('label', 'boq-check'); lb.append(toBook, ' Add them to my price book too')
      const apply = el('button', 'btn-red sm', 'Use the ticked prices') as HTMLButtonElement
      apply.type = 'button'; apply.id = 'quoteApply'
      apply.onclick = () => {
        const seen = new Set<PriceKey>()
        const entries: [PriceKey, number, PriceInfo][] = []
        for (const row of rv.rows) if (row.use && row.k && !seen.has(row.k)) { seen.add(row.k); entries.push([row.k, Math.round(row.rate), { date: rv.date, source: rv.source, kind: rv.kind }]) }
        if (!entries.length) return
        review = null
        notice = `${entries.length} price${entries.length === 1 ? '' : 's'} from ${rv.source} in use.`
        setPrices(`prices from ${rv.source}`, entries, toBook.checked)
      }
      const discard = el('button', 'btn-line sm', 'Discard') as HTMLButtonElement
      discard.type = 'button'
      discard.onclick = () => { review = null; render() }
      const rr = el('div', 'row'); rr.append(lb, discard, apply)
      sec.append(t, el('p', 'mute boq-note', 'Rebar quoted per 12 m bar is turned into a price per kilo. A change of more than 60% is highlighted: check the unit.'), rr)
      parts.unshift(sec)
    }
    body.append(...parts)
  }
  const grid2 = (...xs: HTMLElement[]) => { const g = el('div', 'boq-row2'); g.append(...xs); return g }
  render()

  // Esc closes, wherever the focus went when a tab was redrawn
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && document.getElementById('boqDlg') === m && !document.querySelector('#rulesDlg')) { e.preventDefault(); shut() } }
  const shut = () => { m.remove(); document.removeEventListener('keydown', onKey); document.getElementById('cost')?.focus() }
  close.onclick = shut
  m.onclick = (e) => { if (e.target === m) shut() }
  document.addEventListener('keydown', onKey)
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
