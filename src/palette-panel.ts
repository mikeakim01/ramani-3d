/**
 * House colours and materials: a panel beside the 3D model. Every choice is applied at once
 * (and can be undone); the estimate at the foot follows, because the materials carry prices.
 */
import type { Project } from './model'
import { finishOf } from './finish'
import {
  DOOR_COLOURS, FACADES, FLOOR_MATS, FRAME_COLOURS, PAINTS, PRESETS, ROOF_COLOURS, ROOF_MATS, ZONES,
  startingPalette, type Facade, type FloorMat, type FloorZone, type Palette, type RoofMat,
} from './palette'

export interface PaletteHost {
  project: () => Project
  commit: (label: string) => void
  /** the parent the panel goes in (the 3D view) */
  parent: HTMLElement
  onClose?: () => void
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

export class PalettePanel {
  readonly el: HTMLElement
  private body: HTMLElement
  private est: HTMLElement
  private estTimer = 0
  constructor(private host: PaletteHost) {
    this.el = h('aside', 'pal-panel')
    this.el.setAttribute('role', 'dialog')
    this.el.setAttribute('aria-label', 'House colours and materials')
    this.el.id = 'palPanel'
    const head = h('div', 'pal-head')
    head.append(h('h2', '', 'Colours & materials'))
    const done = h('button', 'btn-red sm', 'Done') as HTMLButtonElement
    done.type = 'button'
    done.onclick = () => this.close()
    head.append(done)
    this.body = h('div', 'pal-body')
    this.est = h('p', 'pal-est')
    this.el.append(head, this.body, this.est)
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close() } })
    host.parent.append(this.el)
    this.render()
    done.focus()
  }

  close() {
    this.el.remove()
    clearTimeout(this.estTimer)
    this.host.onClose?.()
  }

  private get p() { return this.host.project() }
  /** the palette to change: the project's, or one that matches how the house looks now */
  private pal(): Palette {
    const p = this.p
    if (!p.palette) {
      const f = finishOf(p.finish)
      p.palette = startingPalette(f.wall, f.frame, f.mainDoor)
    }
    return p.palette
  }
  private set(label: string, fn: (pal: Palette) => void, keepPreset = false) {
    const pal = this.pal()
    fn(pal)
    if (!keepPreset) delete pal.preset
    this.host.commit(label)
    this.render()
  }

  /** draw the panel again (after a change, or an undo) */
  render() {
    const p = this.p, pal = p.palette, f = finishOf(p.finish)
    const b = this.body
    b.replaceChildren()

    // presets
    b.append(this.section('Ready-made palettes'))
    const pr = h('div', 'pal-presets')
    for (const ps of PRESETS) {
      const btn = h('button', `pal-preset${pal?.preset === ps.id ? ' on' : ''}`) as HTMLButtonElement
      btn.type = 'button'
      btn.dataset.preset = ps.id
      btn.title = ps.blurb
      const strip = h('span', 'pal-strip')
      for (const c of [ps.p.walls, ps.p.accent !== 'none' ? ps.p.accentColour : ps.p.walls, ps.p.roof, ps.p.frames, ps.p.door]) { const i = h('i'); i.style.background = c; strip.append(i) }
      btn.append(strip, h('b', '', ps.name))
      btn.onclick = () => this.set(`Palette: ${ps.name}`, (x) => { const keep = { interior: x.interior, floors: x.floors }; Object.assign(x, ps.p, keep, { preset: ps.id }) }, true)
      pr.append(btn)
    }
    b.append(pr)

    // outside walls
    const cur = pal ?? startingPalette(f.wall, f.frame, f.mainDoor)
    b.append(this.section('Outside walls'))
    b.append(this.chips<Facade>(FACADES.map((x) => [x.id, x.name, x.blurb]), cur.facade, (v) => this.set('Outside finish', (x) => { x.facade = v; x.walls = defaultColour(v, x.walls) }), 'facade'))
    b.append(this.swatches(PAINTS, cur.walls, (c) => this.set('Outside colour', (x) => { x.walls = c }), 'walls'))

    // feature finish
    b.append(this.section('Feature finish', 'A second material on part of the outside'))
    b.append(this.chips<Facade | 'none'>([['none', 'None', 'One finish all round'], ...FACADES.map((x): [Facade, string, string] => [x.id, x.name, x.blurb])], cur.accent, (v) => this.set('Feature finish', (x) => { x.accent = v; if (v !== 'none') x.accentColour = defaultColour(v, x.accentColour, true) }), 'accent'))
    if (cur.accent !== 'none') {
      b.append(this.chips<'ground' | 'upper'>([['ground', 'Ground floor', ''], ['upper', 'Upper floors', '']], cur.accentOn, (v) => this.set('Feature on', (x) => { x.accentOn = v }), 'accentOn'))
      b.append(this.swatches(PAINTS, cur.accentColour, (c) => this.set('Feature colour', (x) => { x.accentColour = c }), 'accentColour'))
    }

    // roof
    b.append(this.section('Roof', p.roof.style === 'none' ? 'Choose a roof in the controls below to see it' : ''))
    b.append(this.chips<RoofMat>(ROOF_MATS.map((x) => [x.id, x.name, '']), cur.roofMat, (v) => this.set('Roof covering', (x) => { x.roofMat = v; x.roof = ROOF_MATS.find((r) => r.id === v)!.colour }), 'roofMat'))
    b.append(this.swatches(ROOF_COLOURS, cur.roof, (c) => this.set('Roof colour', (x) => { x.roof = c }), 'roof'))

    // windows and the front door
    b.append(this.section('Window and door frames'))
    b.append(this.swatches(FRAME_COLOURS, cur.frames, (c) => this.set('Frame colour', (x) => { x.frames = c }), 'frames'))
    b.append(this.section('Front door'))
    b.append(this.swatches(DOOR_COLOURS, cur.door, (c) => this.set('Front door colour', (x) => { x.door = c }), 'door'))

    // inside
    b.append(this.section('Inside walls', `“As the finish” keeps ${f.name}’s colour`))
    b.append(this.swatches(PAINTS, cur.interior ?? '', (c) => this.set('Inside colour', (x) => { if (c) x.interior = c; else delete x.interior }), 'interior', 'As the finish'))

    b.append(this.section('Floors', 'By kind of room; a room can differ on the Rooms step'))
    const grid = h('div', 'pal-floors')
    for (const z of ZONES) {
      const lab = h('label', 'pal-floor')
      lab.append(h('span', '', z.name))
      const sel = document.createElement('select')
      sel.dataset.zone = z.id
      sel.append(new Option('As the finish', ''), ...FLOOR_MATS.map((m) => new Option(m.name, m.id)))
      sel.value = cur.floors?.[z.id] ?? ''
      sel.onchange = () => this.set(`Floors: ${z.name.toLowerCase()}`, (x) => {
        const fl = { ...(x.floors ?? {}) } as Partial<Record<FloorZone, FloorMat>>
        if (sel.value) fl[z.id] = sel.value as FloorMat
        else delete fl[z.id]
        x.floors = fl
      }, true)
      lab.append(sel)
      grid.append(lab)
    }
    b.append(grid)

    if (pal) {
      const reset = h('button', 'btn-line sm pal-reset', 'Back to the finish’s look') as HTMLButtonElement
      reset.type = 'button'
      reset.onclick = () => { delete this.p.palette; this.host.commit('Colours: as the finish'); this.render() }
      b.append(reset)
    }
    this.estimate()
  }

  private section(title: string, note = '') {
    const s = h('div', 'pal-sec')
    s.append(h('h3', '', title))
    if (note) s.append(h('small', '', note))
    return s
  }

  private chips<T extends string>(opts: [T, string, string][], value: T, onSet: (v: T) => void, name: string) {
    const row = h('div', 'pal-chips')
    row.setAttribute('role', 'radiogroup')
    row.dataset.name = name
    for (const [id, label, tip] of opts) {
      const b = h('button', `pal-chip${id === value ? ' on' : ''}`, label) as HTMLButtonElement
      b.type = 'button'
      b.dataset.v = id
      b.setAttribute('role', 'radio')
      b.setAttribute('aria-checked', String(id === value))
      if (tip) b.title = tip
      b.onclick = () => { if (id !== value) onSet(id) }
      row.append(b)
    }
    return row
  }

  private swatches(list: { name: string; hex: string }[], value: string, onSet: (c: string) => void, name: string, none?: string) {
    const row = h('div', 'pal-swatches')
    row.dataset.name = name
    if (none) {
      const b = h('button', `pal-none${!value ? ' on' : ''}`, none) as HTMLButtonElement
      b.type = 'button'
      b.onclick = () => onSet('')
      row.append(b)
    }
    for (const c of list) {
      const b = h('button', `pal-sw${c.hex.toLowerCase() === value.toLowerCase() ? ' on' : ''}`) as HTMLButtonElement
      b.type = 'button'
      b.style.background = c.hex
      b.title = c.name
      b.dataset.hex = c.hex
      b.setAttribute('aria-label', c.name)
      b.onclick = () => onSet(c.hex)
      row.append(b)
    }
    // any colour
    const own = h('label', 'pal-own')
    own.title = 'Any colour'
    const inp = document.createElement('input')
    inp.type = 'color'
    inp.value = /^#[0-9a-f]{6}$/i.test(value) ? value : '#888888'
    inp.setAttribute('aria-label', 'Any colour')
    inp.onchange = () => onSet(inp.value)
    own.append(inp, h('span', '', '+'))
    if (value && !list.some((c) => c.hex.toLowerCase() === value.toLowerCase())) own.classList.add('on')
    row.append(own)
    return row
  }

  /** the cost estimate with these materials (the bill is measured again a moment after a change) */
  private estimate() {
    clearTimeout(this.estTimer)
    this.est.textContent = 'Working out the estimate…'
    this.estTimer = window.setTimeout(async () => {
      try {
        const { buildBoq } = await import('./boq/boq')
        const b = buildBoq(this.p, this.p.boq)
        this.est.replaceChildren('Estimate with these materials: ', h('b', '', `TZS ${(b.total / 1e6).toFixed(1)}M`), h('span', '', ' · VAT not included. Open Cost for the bill.'))
      } catch { this.est.textContent = '' }
    }, 350)
  }
}

/** a material's usual colour when it is first picked (paint keeps the colour it had) */
function defaultColour(f: Facade, current: string, accent = false): string {
  if (f === 'paint' || f === 'textured') return accent ? '#d9d6cf' : current
  return FACADES.find((x) => x.id === f)!.colour
}
