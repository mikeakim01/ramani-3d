/**
 * The Site & rules panel: the plot (size, where the road is, where the house sits on it,
 * the density class) and its details for the permit drawings, and the rule checks with
 * where each comes from. Failures are shown on the plan while the panel's "Show on plan"
 * is on.
 */
import type { Project } from '../model'
import { COUNCILS, DENSITIES, checkProject, siteOf, standardOf, summary, type Density, type Finding, type Site } from './rules'

export interface RulesHost {
  project(): Project
  commit(label: string): void
  /** show these findings on the plan (null: hide), and go to a floor */
  showOnPlan(on: boolean): void
  goToFloor(li: number): void
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}
const ICON: Record<Finding['status'], string> = { pass: '✓', fail: '✕', warn: '!', info: 'i' }

export function openRules(host: RulesHost) {
  document.getElementById('rulesDlg')?.remove()
  const m = el('div', 'modal')
  m.id = 'rulesDlg'
  const card = el('div', 'sheet-card rules-card')
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'rulesTitle')
  const h = el('h2', '', 'Site & rules'); h.id = 'rulesTitle'
  const lead = el('p', 'mute', 'The plot and where the house sits on it, checked against the Urban Planning (Planning Space Standards) Regulations 2018 (GN 93) and the Urban Planning (Building) Regulations 2018 (GN 80). The plot’s own conditions, on its title or the planning scheme, come first.')
  const cols = el('div', 'rules-cols')
  const form = el('form', 'rules-form') as HTMLFormElement
  form.autocomplete = 'off'
  const res = el('div', 'rules-res')
  cols.append(form, res)
  const row = el('div', 'row')
  const show = document.createElement('label'); show.className = 'boq-check'
  const showBox = document.createElement('input'); showBox.type = 'checkbox'; showBox.checked = true; showBox.name = 'showOnPlan'
  show.append(showBox, ' Show on the plan')
  const close = el('button', 'btn-red', 'Done') as HTMLButtonElement
  close.type = 'button'
  row.append(show, close)
  card.append(h, lead, cols, row)
  m.append(card)
  document.body.append(m)

  const P = () => host.project()
  const set = (label: string, fn: (s: Site) => void) => {
    const s = siteOf(P())
    fn(s)
    s.entered = true
    P().site = s
    host.commit(`Site: ${label}`)
    renderResults()
  }

  // ---- the form
  const s0 = siteOf(P())
  const num = (name: keyof Site, label: string, step = 0.1, unit = 'm') => {
    const l = el('label', 'fld')
    const i = document.createElement('input'); i.type = 'number'; i.step = String(step); i.min = '0'; i.name = name; i.value = String(Math.round((s0[name] as number) * 100) / 100)
    i.onchange = () => { const v = parseFloat(i.value); if (isFinite(v) && v >= 0) set(label.toLowerCase(), (s) => { (s[name] as number) = v }) }
    l.append(el('span', '', `${label} (${unit})`), i)
    return l
  }
  const txt = (name: keyof Site, label: string, list?: string[], wide = false) => {
    const l = el('label', `fld${wide ? ' wide' : ''}`)
    const i = document.createElement('input'); i.type = 'text'; i.name = name; i.value = String(s0[name] ?? ''); i.maxLength = 80
    if (list) { const id = `dl-${name}`; i.setAttribute('list', id); const dl = el('datalist'); dl.id = id; for (const o of list) dl.append(new Option(o)); l.append(dl) }
    i.onchange = () => set(label.toLowerCase(), (s) => { (s[name] as string) = i.value.trim() })
    l.append(el('span', '', label), i)
    return l
  }
  const sel = (name: keyof Site, label: string, opts: [string, string][], wide = false) => {
    const l = el('label', `fld${wide ? ' wide' : ''}`)
    const i = document.createElement('select'); i.name = name
    for (const [v, t] of opts) i.append(new Option(t, v))
    i.value = String(s0[name])
    i.onchange = () => { set(label.toLowerCase(), (s) => { (s as unknown as Record<string, string>)[name] = i.value }); renderCustom() }
    l.append(el('span', '', label), i)
    return l
  }
  const head = (t: string) => el('h3', 'rules-h', t)
  const grid = (...xs: HTMLElement[]) => { const g = el('div', 'draw-grid'); g.append(...xs); return g }
  const custom = el('div')
  const renderCustom = () => {
    custom.replaceChildren()
    const s = siteOf(P())
    if (s.density !== 'custom') { const st = standardOf(s); custom.append(el('p', 'mute rules-std', `${st.label} (${st.plot}): setbacks ${st.front} m front, ${st.side} m sides, ${st.rear} m rear; coverage up to ${st.coverage}%; plot ratio up to ${st.ratio}.`)); return }
    const st = standardOf(s)
    const c = (k: 'front' | 'side' | 'rear' | 'coverage' | 'ratio', label: string, unit: string) => {
      const l = el('label', 'fld')
      const i = document.createElement('input'); i.type = 'number'; i.step = '0.1'; i.min = '0'; i.name = `custom-${k}`; i.value = String(st[k])
      i.onchange = () => { const v = parseFloat(i.value); if (isFinite(v)) set(label.toLowerCase(), (x) => { x.custom = { ...x.custom, [k]: v } }) }
      l.append(el('span', '', `${label} (${unit})`), i)
      return l
    }
    custom.append(grid(c('front', 'Front setback', 'm'), c('side', 'Side setbacks', 'm'), c('rear', 'Rear setback', 'm'), c('coverage', 'Plot coverage', '%'), c('ratio', 'Plot ratio', '×')))
  }
  form.append(
    head('The plot'),
    grid(num('width', 'Frontage, along the road'), num('depth', 'Depth, from the road'),
      sel('front', 'The road is', [['down', 'At the bottom of the plan'], ['up', 'At the top of the plan'], ['left', 'On the left of the plan'], ['right', 'On the right of the plan']]),
      sel('density', 'Planning class', [...(Object.entries(DENSITIES).map(([k, v]) => [k, `${v.label}, ${v.plot}`] as [string, string])), ['custom', 'The plot’s own conditions']]),
      num('offsetFront', 'House from the front boundary'), num('offsetSide', 'House from the left boundary'),
      num('plinth', 'Ground floor above the ground', 0.05)),
    custom,
    head('For the permit drawings'),
    grid(txt('council', 'Council', COUNCILS, true), txt('plotNo', 'Plot No.'), txt('block', 'Block'), txt('area', 'Area (mtaa, ward)'), txt('titleNo', 'Title No.'), txt('owner', 'Owner', undefined, true),
      txt('roadName', 'Road'), num('roadWidth', 'Road width', 0.5),
      txt('latitude', 'Latitude'), txt('longitude', 'Longitude'),
      txt('architect', 'Architect'), txt('architectReg', 'AQRB registration No.')),
    head('Neighbouring plots (for the location plan)'),
  )
  const nb = (k: keyof Site['neighbours'], label: string) => {
    const l = el('label', 'fld')
    const i = document.createElement('input'); i.type = 'text'; i.name = `nb-${k}`; i.value = s0.neighbours[k]; i.maxLength = 40
    i.onchange = () => set(`${label.toLowerCase()} plot`, (s) => { s.neighbours = { ...s.neighbours, [k]: i.value.trim() } })
    l.append(el('span', '', label), i)
    return l
  }
  form.append(grid(nb('left', 'Left'), nb('right', 'Right'), nb('rear', 'Behind'), nb('across', 'Across the road')))
  form.onsubmit = (e) => e.preventDefault()
  renderCustom()

  // ---- the results
  function renderResults() {
    const fs = checkProject(P())
    const sm = summary(fs)
    res.replaceChildren()
    const tally = el('p', `rules-tally ${sm.fail ? 'bad' : 'ok'}`, sm.fail ? `${sm.fail} to fix${sm.warn ? `, ${sm.warn} to check` : ''} · ${sm.pass} pass` : `All ${sm.pass} checks pass${sm.warn ? ` (${sm.warn} to check)` : ''}`)
    res.append(tally)
    if (!siteOf(P()).entered) res.append(el('p', 'mute rules-std', 'The plot is assumed until you enter its size: setbacks, coverage and plot ratio depend on it.'))
    for (const g of ['Plot', 'Floors', 'Rooms'] as const) {
      const items = fs.filter((f) => f.group === g)
      if (!items.length) continue
      res.append(el('h3', 'rules-h', g))
      const ul = el('ul', 'rules-list')
      // failures first
      for (const f of [...items].sort((a, b) => order(a.status) - order(b.status))) {
        const li = el('li', `rs-${f.status}`)
        li.dataset.rule = f.id
        const ic = el('span', 'rs-icon', ICON[f.status]); ic.setAttribute('aria-hidden', 'true')
        const t = el('div')
        const b = el('b', '', f.title)
        t.append(b, el('span', '', f.detail))
        if (f.cite) t.append(el('small', '', f.cite))
        li.append(ic, t)
        if (f.level !== undefined && f.status === 'fail') { li.tabIndex = 0; li.title = 'Show it on the plan'; li.onclick = () => { host.goToFloor(f.level!); host.showOnPlan(true); showBox.checked = true } }
        ul.append(li)
      }
      res.append(ul)
    }
    host.showOnPlan(showBox.checked)
  }
  const order = (s: Finding['status']) => ({ fail: 0, warn: 1, info: 2, pass: 3 })[s]
  /** after undo or redo: the fields show the project again */
  function syncForm() {
    const s = siteOf(P()) as unknown as Record<string, unknown>
    for (const f of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name]')) {
      if (document.activeElement === f) continue
      const n = f.name
      const v = n.startsWith('nb-') ? (s.neighbours as Record<string, string>)[n.slice(3)] : n.startsWith('custom-') ? undefined : s[n]
      if (v === undefined) continue
      f.value = typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v)
    }
  }
  renderResults()
  showBox.onchange = () => host.showOnPlan(showBox.checked)

  const shut = () => { m.remove(); document.getElementById('rulesBtn')?.focus() }
  close.onclick = shut
  m.onclick = (e) => { if (e.target === m) shut() }
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); shut() } })
  ;(form.querySelector('input') as HTMLInputElement | null)?.focus()
  return { refresh: () => { syncForm(); renderCustom(); renderResults() } }
}

export type { Density }
