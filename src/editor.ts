import type { DoorStyle, Opening, Pt, Room, Wall, WindowStyle } from './types'
import { level, wallsToMetres, type DimLine, type Level, type Project } from './model'
import { DEFAULTS, len, pointAt, projectOnSeg, roomColor, styleOf, uid } from './types'
import { freeStretch } from './geometry'
import { levelAbove, levelBelow, newStair, stairShape, storeyRise, underlayOf, type Stair } from './build/levels'
import type { Finding } from './rules/rules'

export type Tool = 'select' | 'wall' | 'trace' | 'room' | 'door' | 'window' | 'scale' | 'tape' | 'dim' | 'stair' | 'void' | 'label' | 'pan' | 'entrance'
export type Focus = 'none' | 'scale' | 'walls' | 'openings' | 'rooms' | 'entrance'
export type Sel =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; wallId: string; id: string }
  | { kind: 'label'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'dim'; id: string }
  | { kind: 'stair'; id: string }
  | { kind: 'void'; id: string }
  | null

interface Snap { p: Pt; kind: 'end' | 'wall' | 'align' | 'free'; guides: [Pt, Pt][] }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Plan sheet: the uploaded drawing with an editable overlay of walls, openings and room labels. */
export class Editor {
  tool: Tool = 'select'
  sel: Sel = null
  private p!: Project
  private rooms: Room[] = []
  private z = 1
  private tx = 0
  private ty = 0
  private stage: HTMLDivElement
  private img: HTMLImageElement
  private svg: SVGSVGElement
  private draft: SVGGElement
  private drag: null | { type: 'pan'; x: number; y: number; tx: number; ty: number } | { type: 'wall'; a: Pt; sx: number; sy: number } | { type: 'room'; a: Pt } | { type: 'void'; a: Pt } | { type: 'end'; wallId: string; end: 'a' | 'b' } | { type: 'opening'; wallId: string; id: string } | { type: 'resize'; wallId: string; id: string; end: 'a' | 'b'; fixed: number } | { type: 'move'; wallId: string; q0: Pt; a: Pt; b: Pt; linked: { w: Wall; end: 'a' | 'b'; p: Pt }[]; moved: boolean } | { type: 'label'; id: string } | { type: 'stair'; id: string; q0: Pt; x: number; y: number; moved: boolean } | { type: 'newstair'; a: Pt } = null
  private scaleA: Pt | null = null
  /** tape measure: first end while measuring, and where the press started (a drag measures too) */
  private tapeA: Pt | null = null
  /** dimension tool: the two measured points, then the line is pulled out to its place */
  private dimA: Pt | null = null
  private dimB: Pt | null = null
  private tapeDown: { x: number; y: number } | null = null
  /** settings for new walls, doors and windows (set from the tool bar) */
  opts: { wallT: number | null; doorStyle: DoorStyle; doorW: number; windowStyle: WindowStyle; windowW: number; sill: number; head: number } = {
    wallT: null, doorStyle: 'single', doorW: DEFAULTS.door, windowStyle: 'casement', windowW: DEFAULTS.window, sill: DEFAULTS.sill, head: DEFAULTS.head,
  }
  /** the drawing's dark pixels, for the trace tool (built on first use) */
  private ink: { m: Uint8Array; W: number; H: number } | null = null
  /** click-to-chain wall drawing: first and last point of the run */
  private chainStart: Pt | null = null
  private chainLast: Pt | null = null
  /** a length typed while drawing a run of walls ("3.5", then Enter) */
  private typed = ''
  /** last pointer position over the plan, and whether Shift was held (direction of a typed wall) */
  private lastQ: Pt | null = null
  private lastFree = false
  private nudgeTimer = 0
  private pointers = new Map<number, { x: number; y: number }>()
  /** last press, to spot double-clicks (the overlay is redrawn between clicks, so the browser misses them) */
  private lastDown = { t: 0, x: 0, y: 0 }
  private pinch: { d: number; z: number; cx: number; cy: number } | null = null
  /** keep the drawing fitted to the pane until the user pans or zooms */
  private autoFit = true
  /** called with 'live' while dragging and 'commit' (with a label for undo) when an edit is done */
  onChange: (kind: 'live' | 'commit', label?: string) => void = () => {}
  onSelect: (s: Sel) => void = () => {}
  onScalePicked: (px: number) => void = () => {}
  onPickEntrance: (wallId: string, openingId: string) => void = () => {}
  /** exterior doors that can be the main entrance */
  candidates = new Set<string>()
  entranceId: string | null = null
  private scan: HTMLDivElement

  constructor(readonly el: HTMLElement) {
    this.stage = document.createElement('div')
    this.stage.className = 'stage'
    this.img = document.createElement('img')
    this.img.className = 'plan-img'
    this.img.alt = 'Uploaded floor plan'
    this.img.draggable = false
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    this.svg.classList.add('overlay')
    this.draft = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    this.stage.append(this.img, this.svg)
    el.appendChild(this.stage)
    this.scan = document.createElement('div')
    this.scan.className = 'scan'
    this.stage.appendChild(this.scan)
    this.bind()
    new ResizeObserver(() => { if (this.autoFit && this.p && el.clientWidth) { this.fit(); this.render() } }).observe(el)
  }

  /** the level being edited */
  private get lv(): Level { return level(this.p) }
  /** metres per drawing pixel */
  /** the drawing under the floor being edited, and where its corner sits on the plan */
  private get ul() { return underlayOf(this.p, level(this.p)) }
  private get m() { return this.ul.mPerPx }
  private get ox() { return this.ul.ox ?? 0 }
  private get oy() { return this.ul.oy ?? 0 }
  /** metres per screen pixel at the current zoom: for snap distances, handles and line widths */
  private get u() { return this.m / this.z }

  /**
   * The drawing sits in the stage at its own pixel size; the overlay on top is drawn in METRES
   * (its viewBox is the drawing's size in metres), so the model needs no conversion to draw.
   */
  setProject(p: Project, rooms: Room[], fit = false) {
    const next = underlayOf(p, level(p))
    const imgChanged = !this.p || this.ul.image !== next.image || this.ul.w !== next.w
    if (imgChanged) this.ink = null
    this.p = p
    this.rooms = rooms
    const { w, h, image, mPerPx } = next
    const ox = next.ox ?? 0, oy = next.oy ?? 0
    if (imgChanged) {
      if (image) this.img.src = image
      else this.img.removeAttribute('src')
    }
    this.img.style.width = `${w}px`
    this.img.style.height = `${h}px`
    this.svg.setAttribute('viewBox', `${ox} ${oy} ${w * mPerPx} ${h * mPerPx}`)
    // a floor moved to line up with the one below, or walls drawn past the drawing, still show
    this.svg.style.overflow = 'visible'
    this.svg.setAttribute('width', String(w))
    this.svg.setAttribute('height', String(h))
    this.svg.style.width = `${w}px`
    this.svg.style.height = `${h}px`
    if (fit) this.fit()
    this.render()
  }

  setTool(t: Tool) {
    this.typed = ''
    this.tool = t
    this.scaleA = null
    this.tapeA = null
    this.dimA = this.dimB = null
    this.chainStart = this.chainLast = null
    this.draft.innerHTML = ''
    this.el.dataset.tool = t
    this.render()
  }

  select(s: Sel) {
    this.sel = s
    this.render()
    this.onSelect(s)
  }

  /** Esc: end a wall run or a measurement in progress. Returns true if something was cancelled. */
  cancelDraft() {
    if (!this.chainLast && !this.scaleA && !this.drag && !this.tapeA && !this.dimA && !this.draft.querySelector('.tape')) return false
    this.typed = ''
    this.tapeA = null
    this.dimA = this.dimB = null
    this.chainStart = this.chainLast = null
    this.scaleA = null
    this.drag = null
    this.draft.innerHTML = ''
    return true
  }

  setPlanOpacity(o: number) { this.img.style.opacity = String(o) }
  setFocus(f: Focus) { this.el.dataset.focus = f }
  setScanning(on: boolean) { this.el.classList.toggle('scanning', on) }

  fit() {
    if (!this.p) return
    this.autoFit = true
    const W = this.el.clientWidth || 600, H = this.el.clientHeight || 400
    const { w, h } = this.ul
    this.z = Math.min(W / w, H / h) * 0.94
    this.tx = (W - w * this.z) / 2
    this.ty = (H - h * this.z) / 2
    this.apply()
  }
  /** show a plan area (metres), with the drawing, on screen */
  fitPlan(b: { x0: number; y0: number; x1: number; y1: number }) {
    if (!this.p) return
    const W = this.el.clientWidth || 600, H = this.el.clientHeight || 400
    const { w, h } = this.ul
    // in drawing pixels, together with the drawing itself
    const px0 = Math.min(0, (b.x0 - this.ox) / this.m), py0 = Math.min(0, (b.y0 - this.oy) / this.m)
    const px1 = Math.max(w, (b.x1 - this.ox) / this.m), py1 = Math.max(h, (b.y1 - this.oy) / this.m)
    this.autoFit = false
    this.z = Math.min(W / (px1 - px0), H / (py1 - py0)) * 0.9
    this.tx = (W - (px1 - px0) * this.z) / 2 - px0 * this.z
    this.ty = (H - (py1 - py0) * this.z) / 2 - py0 * this.z
    this.apply()
    this.render()
  }
  zoomBy(f: number, cx = this.el.clientWidth / 2, cy = this.el.clientHeight / 2) {
    this.autoFit = false
    const nz = Math.max(0.08, Math.min(12, this.z * f))
    this.tx = cx - ((cx - this.tx) / this.z) * nz
    this.ty = cy - ((cy - this.ty) / this.z) * nz
    this.z = nz
    this.apply()
  }
  private apply() {
    this.stage.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.z})`
    this.el.style.setProperty('--z', String(this.z))
  }

  /** pointer → plan position in metres */
  private toPlan(e: { clientX: number; clientY: number }): Pt {
    const r = this.el.getBoundingClientRect()
    return { x: ((e.clientX - r.left - this.tx) / this.z) * this.m + this.ox, y: ((e.clientY - r.top - this.ty) / this.z) * this.m + this.oy }
  }

  // ---------------------------------------------------------------- render
  render() {
    if (!this.p) return
    const sw = this.u
    const parts: string[] = []
    // rooms (tint)
    parts.push('<g class="rooms">')
    for (const r of this.rooms) {
      const on = this.sel?.kind === 'room' && this.sel.id === r.id ? ' on' : ''
      parts.push(`<g class="room${on}" data-room="${r.id}" fill="${roomColor(r.type)}">`)
      for (const q of r.rects) parts.push(`<rect x="${q.x}" y="${q.y}" width="${q.w}" height="${q.h}"/>`)
      parts.push('</g>')
    }
    parts.push('</g><g class="walls">')
    for (const w of this.lv.walls) {
      const on = this.sel?.kind === 'wall' && this.sel.id === w.id ? ' on' : ''
      parts.push(`<line class="wall${on}" data-wall="${w.id}" x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke-width="${Math.max(w.t, 3 * sw)}"/>`)
      for (const o of w.openings) {
        const a = pointAt(w, o.at - o.w / 2), b = pointAt(w, o.at + o.w / 2)
        const selOn = this.sel?.kind === 'opening' && this.sel.id === o.id
        const oon = (selOn ? ' on' : '') + (this.candidates.has(o.id) ? ' cand' : '') + (this.entranceId === o.id ? ' entrance' : '')
        parts.push(this.symbol(w, o, sw))
        parts.push(`<line class="op ${o.kind}${oon}" data-op="${o.id}" data-wall="${w.id}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${Math.max(w.t + 2 * sw, 5 * sw)}"/>`)
        if (selOn) for (const [q, end] of [[a, 'a'], [b, 'b']] as const) parts.push(`<circle class="handle op-handle" data-end="${end}" cx="${q.x}" cy="${q.y}" r="${6 * sw}" stroke-width="${2 * sw}"/>`)
      }
      if (on) for (const q of [w.a, w.b]) parts.push(`<circle class="handle" cx="${q.x}" cy="${q.y}" r="${7 * sw}" stroke-width="${2 * sw}"/>`)
    }
    // main entrance marker
    for (const w of this.lv.walls) for (const o of w.openings) {
      if (o.id !== this.entranceId && !this.candidates.has(o.id)) continue
      const c = pointAt(w, o.at)
      const main = o.id === this.entranceId
      parts.push(`<g class="ent-mark${main ? ' main' : ''}" data-op="${o.id}" data-wall="${w.id}"><circle cx="${c.x}" cy="${c.y}" r="${Math.max(o.w * 0.75, 16 * sw)}" stroke-width="${2.5 * sw}"/>${main ? `<text x="${c.x}" y="${c.y - Math.max(o.w * 0.75, 16 * sw) - 6 * sw}" font-size="${12 * sw}" stroke-width="${3 * sw}">ENTRANCE</text>` : ''}</g>`)
    }
    parts.push('</g><g class="labels">')
    for (const l of this.lv.labels) {
      const on = this.sel?.kind === 'label' && this.sel.id === l.id ? ' on' : ''
      const fs = 13 * sw
      parts.push(`<g class="lbl${on}" data-label="${l.id}" transform="translate(${l.p.x},${l.p.y})"><circle r="${5 * sw}" stroke-width="${1.5 * sw}" fill="${roomColor(l.type)}"/><text x="${8 * sw}" y="${4 * sw}" font-size="${fs}" stroke-width="${3 * sw}">${esc(l.name)}</text></g>`)
    }
    // stairs from this floor (UP), and those coming up from the floor below (DN, dashed)
    // double-height voids: the open part of this floor, crossed through
    parts.push('</g><g class="voids">')
    for (const v of this.lv.voids ?? []) {
      const on = this.sel?.kind === 'void' && this.sel.id === v.id ? ' on' : ''
      const fs = 12 * sw
      parts.push(`<g class="void${on}" data-void="${v.id}"><rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" stroke-width="${1.5 * sw}"/><path d="M${v.x} ${v.y}L${v.x + v.w} ${v.y + v.h}M${v.x + v.w} ${v.y}L${v.x} ${v.y + v.h}" stroke-width="${1 * sw}"/><text x="${v.x + v.w / 2}" y="${v.y + v.h / 2 - 6 * sw}" font-size="${fs}" stroke-width="${3 * sw}">VOID</text></g>`)
    }
    parts.push('</g><g class="stairs">')
    for (const st of this.lv.stairs ?? []) parts.push(this.stairSvg(st, this.sel?.kind === 'stair' && this.sel.id === st.id))
    const bi = levelBelow(this.p, this.p.active)
    if (bi !== undefined) for (const st of this.p.levels[bi].stairs ?? []) parts.push(this.stairSvg(st, false, false, bi))
    parts.push('</g><g class="flags">')
    if (this.flags) parts.push(this.flagsSvg())
    parts.push('</g><g class="dims">')
    for (const dl of this.lv.dims ?? []) parts.push(this.dimSvg(dl, this.sel?.kind === 'dim' && this.sel.id === dl.id))
    parts.push('</g>')
    this.svg.innerHTML = parts.join('')
    this.svg.appendChild(this.draft)
  }

  // ---------------------------------------------------------------- input
  private bind() {
    const el = this.el
    el.addEventListener('wheel', (e) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
      this.render()
    }, { passive: false })

    el.addEventListener('pointerdown', (e) => {
      if (!this.p) return
      el.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()]
        const r = el.getBoundingClientRect()
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.z, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top }
        this.drag = null
        this.draft.innerHTML = ''
        return
      }
      const q = this.toPlan(e)
      const now = performance.now()
      const dbl = now - this.lastDown.t < 380 && Math.hypot(e.clientX - this.lastDown.x, e.clientY - this.lastDown.y) < 8
      this.lastDown = { t: dbl ? 0 : now, x: e.clientX, y: e.clientY }
      if (dbl && this.onDouble(q)) return
      if (e.button === 1 || this.tool === 'pan' || (e.button === 0 && e.altKey)) {
        this.drag = { type: 'pan', x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty }
        return
      }
      const target = e.target as Element
      // resize handles of the selected opening work in every editing tool
      const oh = target.closest('.op-handle') as SVGElement | null
      if (oh && this.sel?.kind === 'opening' && ['select', 'door', 'window'].includes(this.tool)) {
        const w = this.wall(this.sel.wallId)!
        const o = w.openings.find((x) => x.id === (this.sel as { id: string }).id)!
        const end = oh.dataset.end as 'a' | 'b'
        this.drag = { type: 'resize', wallId: w.id, id: o.id, end, fixed: end === 'a' ? o.at + o.w / 2 : o.at - o.w / 2 }
        return
      }
      // with the door or window tool, clicking an existing opening picks it up instead of adding another
      if (this.tool === 'door' || this.tool === 'window') {
        const op = target.closest('[data-op]') as SVGElement | null
        if (op) { this.select({ kind: 'opening', wallId: op.dataset.wall!, id: op.dataset.op! }); this.drag = { type: 'opening', wallId: op.dataset.wall!, id: op.dataset.op! }; return }
      }
      switch (this.tool) {
        case 'select': {
          const h = target.closest('.handle')
          if (h && this.sel?.kind === 'wall') {
            const w = this.wall(this.sel.id)!
            const end = Math.hypot(q.x - w.a.x, q.y - w.a.y) < Math.hypot(q.x - w.b.x, q.y - w.b.y) ? 'a' : 'b'
            this.drag = { type: 'end', wallId: w.id, end }
            return
          }
          const lbl = target.closest('[data-label]') as SVGElement | null
          if (lbl) { this.select({ kind: 'label', id: lbl.dataset.label! }); this.drag = { type: 'label', id: lbl.dataset.label! }; return }
          const dm = target.closest('[data-dim]') as SVGElement | null
          if (dm) { this.select({ kind: 'dim', id: dm.dataset.dim! }); return }
          const sg = target.closest('[data-stair]') as SVGElement | null
          if (sg && sg.dataset.stair) {
            const st = (this.lv.stairs ?? []).find((x) => x.id === sg.dataset.stair)!
            this.select({ kind: 'stair', id: st.id })
            this.drag = { type: 'stair', id: st.id, q0: q, x: st.x, y: st.y, moved: false }
            return
          }
          const op = target.closest('[data-op]') as SVGElement | null
          if (op) { this.select({ kind: 'opening', wallId: op.dataset.wall!, id: op.dataset.op! }); this.drag = { type: 'opening', wallId: op.dataset.wall!, id: op.dataset.op! }; return }
          const hit = this.hitWall(q)
          if (hit) {
            // select, and get ready to move the whole wall (walls joined to it stretch along)
            this.select({ kind: 'wall', id: hit.w.id })
            this.drag = { type: 'move', wallId: hit.w.id, q0: q, a: { ...hit.w.a }, b: { ...hit.w.b }, linked: this.joinedEnds(hit.w), moved: false }
            return
          }
          const vd = target.closest('[data-void]') as SVGElement | null
          if (vd) { this.select({ kind: 'void', id: vd.dataset.void! }); return }
          const room = target.closest('[data-room]') as SVGElement | null
          if (room) { this.select({ kind: 'room', id: room.dataset.room! }); return }
          this.select(null)
          this.drag = { type: 'pan', x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty }
          return
        }
        case 'wall': {
          if (this.chainLast) {
            // next point of a run: add a wall; clicking the start (or the same point) ends the run
            const b = this.ortho(this.chainLast, this.snap(q).p, e.shiftKey)
            const closes = this.chainStart && Math.hypot(b.x - this.chainStart.x, b.y - this.chainStart.y) < 10 * this.u
            if (Math.hypot(b.x - this.chainLast.x, b.y - this.chainLast.y) > 0.2) {
              this.addWall(this.chainLast, closes ? { ...this.chainStart! } : b)
              this.chainLast = closes ? null : b
              if (closes) this.chainStart = null
            } else {
              this.chainStart = this.chainLast = null
            }
            this.drawWallDraft(q, e.shiftKey)
            return
          }
          this.drag = { type: 'wall', a: this.snap(q).p, sx: e.clientX, sy: e.clientY }
          return
        }
        case 'room':
          this.drag = { type: 'room', a: this.snap(q).p }
          return
        case 'void':
          this.drag = { type: 'void', a: this.snap(q).p }
          return
        case 'trace': {
          const w = this.traceAt(q)
          if (!w) { this.onHint('No wall line found there. Click on the dark wall line itself.'); return }
          this.lv.walls.push(w)
          this.onChange('commit', 'Trace wall')
          this.select({ kind: 'wall', id: w.id })
          return
        }
        case 'door':
        case 'window': {
          const pl = this.placeOpening(q, this.tool)
          if (!pl || pl.blocked) return
          const o: Opening = this.tool === 'door'
            ? { id: uid('o'), kind: 'door', at: pl.at, w: pl.w, style: this.opts.doorStyle, hinge: 'a', side: 1 }
            : { id: uid('o'), kind: 'window', at: pl.at, w: pl.w, style: this.opts.windowStyle, sill: this.opts.sill, head: this.opts.head }
          pl.wall.openings.push(o)
          this.onChange('commit', this.tool === 'door' ? 'Add door' : 'Add window')
          this.select({ kind: 'opening', wallId: pl.wall.id, id: o.id })
          return
        }
        case 'scale': {
          if (!this.scaleA) { this.scaleA = q; this.drawScale(q, q); return }
          const d = Math.hypot(q.x - this.scaleA.x, q.y - this.scaleA.y)
          this.drawScale(this.scaleA, q)
          this.scaleA = null
          if (d / this.u > 4) this.onScalePicked(d / this.m)
          return
        }
        case 'stair': {
          this.drag = { type: 'newstair', a: this.snap(q).p }
          return
        }
        case 'dim': {
          // first click: start; second: end; third: where the line goes
          if (!this.dimA) { this.dimA = this.snap(q).p; this.drawDimDraft(q); return }
          if (!this.dimB) {
            const b = this.ortho(this.dimA, this.snap(q).p, e.shiftKey)
            if (Math.hypot(b.x - this.dimA.x, b.y - this.dimA.y) < 0.02) return
            this.dimB = b
            this.drawDimDraft(q)
            return
          }
          const dl: DimLine = { id: uid('dm'), a: this.dimA, b: this.dimB, off: this.dimOffset(this.dimA, this.dimB, q) }
          ;(this.lv.dims ??= []).push(dl)
          this.dimA = this.dimB = null
          this.draft.innerHTML = ''
          this.onChange('commit', 'Add dimension')
          this.select({ kind: 'dim', id: dl.id })
          return
        }
        case 'tape': {
          const p = this.snap(q).p
          if (!this.tapeA) { this.tapeA = p; this.tapeDown = { x: e.clientX, y: e.clientY }; this.drawTape(p, p); return }
          this.drawTape(this.tapeA, this.tapeEnd(this.tapeA, q, e.shiftKey))
          this.tapeA = null
          this.tapeDown = null
          return
        }
        case 'entrance': {
          const mark = target.closest('[data-op]') as SVGElement | null
          if (mark && this.candidates.has(mark.dataset.op!)) { this.onPickEntrance(mark.dataset.wall!, mark.dataset.op!); return }
          // nearest candidate door within reach
          let best: { w: string; o: string; d: number } | null = null
          for (const w of this.lv.walls) for (const o of w.openings) {
            if (!this.candidates.has(o.id)) continue
            const c = pointAt(w, o.at)
            const d = Math.hypot(c.x - q.x, c.y - q.y)
            if (d < Math.max(o.w, 40 * this.u) && (!best || d < best.d)) best = { w: w.id, o: o.id, d }
          }
          if (best) this.onPickEntrance(best.w, best.o)
          else this.drag = { type: 'pan', x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty }
          return
        }
        case 'label': {
          const l = { id: uid('l'), p: q, name: 'Room', type: 'other' as const }
          this.lv.labels.push(l)
          this.onChange('commit', 'Name a space')
          this.select({ kind: 'label', id: l.id })
          return
        }
      }
    })

    el.addEventListener('pointermove', (e) => {
      if (!this.p) return
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()]
        const f = Math.hypot(a.x - b.x, a.y - b.y) / this.pinch.d
        const nz = Math.max(0.08, Math.min(12, this.pinch.z * f))
        this.zoomBy(nz / this.z, this.pinch.cx, this.pinch.cy)
        return
      }
      const q = this.toPlan(e)
      this.lastQ = q
      this.lastFree = e.shiftKey
      if (this.tool === 'scale' && this.scaleA) { this.drawScale(this.scaleA, q); return }
      if (this.tool === 'dim') { this.drawDimDraft(q, e.shiftKey); return }
      if (this.tool === 'tape') {
        if (this.tapeA) this.drawTape(this.tapeA, this.tapeEnd(this.tapeA, q, e.shiftKey))
        else if (!this.draft.querySelector('.tape')) this.draft.innerHTML = this.guidesSvg(this.snap(q))
        return
      }
      const d = this.drag
      if (!d) {
        // hover previews: where a wall would start or continue, where a door or window would go
        if (this.tool === 'wall' || this.tool === 'room') this.drawWallDraft(q, e.shiftKey)
        else if (this.tool === 'door' || this.tool === 'window') {
          const over = (e.target as Element).closest?.('[data-op], .op-handle')
          if (over) this.draft.innerHTML = ''
          else this.drawOpeningGhost(q, this.tool)
        }
        return
      }
      if (d.type === 'pan') {
        this.autoFit = false
        this.tx = d.tx + e.clientX - d.x
        this.ty = d.ty + e.clientY - d.y
        this.apply()
      } else if (d.type === 'wall') {
        this.drawWallDraft(q, e.shiftKey, d.a)
      } else if (d.type === 'room' || d.type === 'void') {
        this.drawRoomDraft(d.a, this.snap(q).p)
      } else if (d.type === 'end') {
        const w = this.wall(d.wallId)!
        const other = d.end === 'a' ? w.b : w.a
        const sn = this.snap(q, w.id)
        w[d.end] = this.ortho(other, sn.p, e.shiftKey)
        for (const o of w.openings) o.at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, o.at))
        this.onChange('live')
        this.draft.innerHTML = this.guidesSvg(sn) + this.measureSvg(other, w[d.end])
      } else if (d.type === 'resize') {
        const w = this.wall(d.wallId)!
        const o = w.openings.find((x) => x.id === d.id)!
        const L = len(w)
        const sNow = Math.max(0, Math.min(L, projectOnSeg(q, w.a, w.b).s))
        const min = 0.3
        let lo = Math.min(d.fixed, sNow), hi = Math.max(d.fixed, sNow)
        if (hi - lo < min) { if (d.end === 'a') lo = hi - min; else hi = lo + min }
        // don't run into neighbouring openings
        for (const x of w.openings) {
          if (x === o) continue
          const x0 = x.at - x.w / 2, x1 = x.at + x.w / 2
          if (x1 <= d.fixed && lo < x1) lo = x1
          if (x0 >= d.fixed && hi > x0) hi = x0
        }
        o.at = (lo + hi) / 2
        o.w = Math.max(min, hi - lo)
        this.onChange('live')
        this.draft.innerHTML = this.measureSvg(pointAt(w, lo), pointAt(w, hi))
      } else if (d.type === 'move') {
        const w = this.wall(d.wallId)!
        // move straight across the wall only, so it stays in line
        const L = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) || 1
        const nx = -(d.b.y - d.a.y) / L, ny = (d.b.x - d.a.x) / L
        const off = (q.x - d.q0.x) * nx + (q.y - d.q0.y) * ny
        if (!d.moved && Math.abs(off) / this.u < 4) return
        d.moved = true
        w.a = { x: d.a.x + nx * off, y: d.a.y + ny * off }
        w.b = { x: d.b.x + nx * off, y: d.b.y + ny * off }
        for (const l of d.linked) l.w[l.end] = { x: l.p.x + nx * off, y: l.p.y + ny * off }
        this.onChange('live')
        this.draft.innerHTML = `<g class="measure-tag"><rect x="${(w.a.x + w.b.x) / 2 - 34 * this.u}" y="${(w.a.y + w.b.y) / 2 - 26 * this.u}" width="${68 * this.u}" height="${16 * this.u}" rx="${2 * this.u}"/><text x="${(w.a.x + w.b.x) / 2}" y="${(w.a.y + w.b.y) / 2 - 17 * this.u}" font-size="${12 * this.u}">${off >= 0 ? '+' : '−'}${Math.abs(off).toFixed(2)} m</text></g>`
      } else if (d.type === 'opening') {
        const w = this.wall(d.wallId)!
        const o = w.openings.find((x) => x.id === d.id)!
        let at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, projectOnSeg(q, w.a, w.b).s))
        const fs = freeStretch(w, at, this.lv.walls, o.id)
        const mid = (fs.lo + fs.hi) / 2
        if (fs.hi - fs.lo >= o.w && Math.abs(at - mid) < Math.max(0.08, 10 * this.u)) at = mid
        o.at = at
        this.onChange('live')
        this.draft.innerHTML = this.gapTags(w, o.at, o.w, o.id)
      } else if (d.type === 'label') {
        const l = this.lv.labels.find((x) => x.id === d.id)!
        l.p = q
        this.render()
      } else if (d.type === 'stair') {
        const st = (this.lv.stairs ?? []).find((x) => x.id === d.id)!
        if (Math.hypot(q.x - d.q0.x, q.y - d.q0.y) > 0.02) d.moved = true
        st.x = d.x + q.x - d.q0.x
        st.y = d.y + q.y - d.q0.y
        this.render()
      } else if (d.type === 'newstair') {
        const st = this.stairGhost(d.a, q, e.shiftKey)
        this.draft.innerHTML = this.stairSvg(st, false, true)
      }
    })

    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId)
      if (this.pointers.size < 2) this.pinch = null
      // tape: a press, drag and release measures in one go
      if (this.tool === 'tape' && this.tapeA && this.tapeDown && Math.hypot(e.clientX - this.tapeDown.x, e.clientY - this.tapeDown.y) > 8) {
        this.drawTape(this.tapeA, this.tapeEnd(this.tapeA, this.toPlan(e), e.shiftKey))
        this.tapeA = null
      }
      this.tapeDown = null
      const d = this.drag
      this.drag = null
      if (!d || !this.p) return
      if (d.type === 'wall') {
        const b = this.ortho(d.a, this.snap(this.toPlan(e)).p, e.shiftKey)
        this.draft.innerHTML = ''
        const clicked = Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5
        if (clicked) {
          // a click (no drag) starts a run of walls: click point to point
          this.chainStart = this.chainLast = d.a
          this.drawWallDraft(this.toPlan(e), e.shiftKey)
        } else if (Math.hypot(b.x - d.a.x, b.y - d.a.y) > 0.2) {
          const w = this.addWall(d.a, b)
          this.select({ kind: 'wall', id: w.id })
        }
      } else if (d.type === 'room') {
        const b = this.snap(this.toPlan(e)).p
        this.draft.innerHTML = ''
        this.addRoom(d.a, b)
      } else if (d.type === 'void') {
        const b = this.snap(this.toPlan(e)).p
        this.draft.innerHTML = ''
        this.addVoid(d.a, b)
      } else if (d.type === 'move') {
        this.draft.innerHTML = ''
        if (d.moved) this.onChange('commit', 'Move wall')
      } else if (d.type === 'resize') {
        this.draft.innerHTML = ''
        this.onChange('commit', 'Resize opening')
      } else if (d.type === 'stair') {
        if (d.moved) this.onChange('commit', 'Move stair')
      } else if (d.type === 'newstair') {
        const st = this.stairGhost(d.a, this.toPlan(e), e.shiftKey)
        ;(this.lv.stairs ??= []).push(st)
        this.draft.innerHTML = ''
        this.onChange('commit', 'Add stair')
        this.select({ kind: 'stair', id: st.id })
      } else if (d.type === 'end' || d.type === 'opening' || d.type === 'label') {
        if (d.type === 'opening') this.draft.innerHTML = ''
        this.onChange('commit', d.type === 'end' ? 'Move wall end' : d.type === 'opening' ? 'Move opening' : 'Move name')
      }
    }
    el.addEventListener('pointerleave', () => { if (!this.drag && !this.chainLast && !this.scaleA && !this.tapeA && this.tool !== 'tape') this.draft.innerHTML = '' })
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  private wall(id: string) { return this.lv.walls.find((w) => w.id === id) }

  private hitWall(q: Pt, extra = 6) {
    let best: { w: Wall; d: number; s: number } | null = null
    for (const w of this.lv.walls) {
      const pr = projectOnSeg(q, w.a, w.b)
      if (pr.d <= Math.max(w.t / 2, 4 * this.u) + extra * this.u && (!best || pr.d < best.d)) best = { w, d: pr.d, s: pr.s }
    }
    return best
  }

  /**
   * Snapping for drawing, in order: an existing wall end; a point on an existing wall
   * (T-junctions); lining up with wall ends across or down (with a guide line).
   */
  private snap(q: Pt, skip?: string): Snap {
    const r = 12 * this.u
    let best: Pt | null = null, bd = r
    for (const w of this.lv.walls) {
      if (w.id === skip) continue
      for (const e of [w.a, w.b]) { const d = Math.hypot(e.x - q.x, e.y - q.y); if (d < bd) { bd = d; best = e } }
    }
    if (best) return { p: { ...best }, kind: 'end', guides: [] }
    let on: Pt | null = null
    bd = r
    for (const w of this.lv.walls) {
      if (w.id === skip) continue
      const pr = projectOnSeg(q, w.a, w.b)
      if (pr.d < bd) { bd = pr.d; on = pointAt(w, pr.s) }
    }
    if (on) return { p: on, kind: 'wall', guides: [] }
    // line up with wall ends
    const p = { ...q }
    const guides: [Pt, Pt][] = []
    let bx = r, by = r, gx: Pt | null = null, gy: Pt | null = null
    for (const w of this.lv.walls) {
      if (w.id === skip) continue
      for (const e of [w.a, w.b]) {
        if (Math.abs(e.x - q.x) < bx) { bx = Math.abs(e.x - q.x); p.x = e.x; gx = e }
        if (Math.abs(e.y - q.y) < by) { by = Math.abs(e.y - q.y); p.y = e.y; gy = e }
      }
    }
    if (gx) guides.push([gx, { x: gx.x, y: p.y }])
    if (gy) guides.push([gy, { x: p.x, y: gy.y }])
    return { p, kind: guides.length ? 'align' : 'free', guides }
  }

  private guidesSvg(sn: Snap) {
    const sw = this.u
    const g = sn.guides.map(([a, b]) => `<line class="guide" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${1.2 * sw}" stroke-dasharray="${6 * sw} ${4 * sw}"/>`).join('')
    const mark = sn.kind === 'end'
      ? `<rect class="snap-mark" x="${sn.p.x - 6 * sw}" y="${sn.p.y - 6 * sw}" width="${12 * sw}" height="${12 * sw}" stroke-width="${2 * sw}"/>`
      : sn.kind === 'wall'
        ? `<path class="snap-mark" d="M${sn.p.x - 7 * sw},${sn.p.y}L${sn.p.x},${sn.p.y - 7 * sw}L${sn.p.x + 7 * sw},${sn.p.y}L${sn.p.x},${sn.p.y + 7 * sw}Z" stroke-width="${2 * sw}"/>`
        : `<circle class="snap-mark free" cx="${sn.p.x}" cy="${sn.p.y}" r="${4 * sw}" stroke-width="${1.5 * sw}"/>`
    return g + mark
  }

  private measureSvg(a: Pt, b: Pt, text?: string) {
    const sw = this.u
    const m = Math.hypot(b.x - a.x, b.y - a.y)
    if (m < 0.05 && !text) return ''
    const t = text ?? `${m.toFixed(2)} m`
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2 - 12 * sw
    return `<g class="measure-tag"><rect x="${x - (t.length * 3.6 + 6) * sw}" y="${y - 11 * sw}" width="${(t.length * 7.2 + 12) * sw}" height="${16 * sw}" rx="${2 * sw}"/><text x="${x}" y="${y + 1 * sw}" font-size="${12 * sw}">${t}</text></g>`
  }

  /** Wall tool preview: snap marker and guides, plus the wall being drawn (drag or run). */
  private drawWallDraft(q: Pt, free: boolean, from: Pt | null = this.chainLast) {
    const sn = this.snap(q)
    let html = ''
    if (from) {
      let b = this.ortho(from, sn.p, free)
      const typed = from === this.chainLast ? this.typedLength() : null
      if (typed !== null) b = this.along(from, b, typed)
      const m = Math.hypot(b.x - from.x, b.y - from.y)
      // angle the way a drawing reads it: 0° to the right, 90° up the sheet
      const deg = m > 0.01 ? ((Math.round((Math.atan2(from.y - b.y, b.x - from.x) * 180) / Math.PI) % 360) + 360) % 360 : 0
      const text = this.typed
        ? `${this.typed}▏m · ${deg}° · Enter`
        : `${m.toFixed(2)} m · ${deg}°${from === this.chainLast && Editor.keys ? ' · type a length' : ''}`
      html += `<line class="wall draft" x1="${from.x}" y1="${from.y}" x2="${b.x}" y2="${b.y}" stroke-width="${this.defaultT()}"/>` + this.measureSvg(from, b, text)
      if (this.chainStart && this.chainLast) html += `<circle class="chain-start" cx="${this.chainStart.x}" cy="${this.chainStart.y}" r="${8 * this.u}" stroke-width="${2 * this.u}"/>`
    }
    this.draft.innerHTML = html + this.guidesSvg(sn)
  }

  private drawRoomDraft(a: Pt, b: Pt) {
    const sw = this.u
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
    const t = `${w.toFixed(2)} × ${h.toFixed(2)} m · ${(w * h).toFixed(1)} m²`
    this.draft.innerHTML = `<rect class="room-draft" x="${x0}" y="${y0}" width="${w}" height="${h}" stroke-width="${this.defaultT()}"/>` +
      `<g class="measure-tag"><rect x="${x0 + w / 2 - (t.length * 3.6 + 6) * sw}" y="${y0 + h / 2 - 9 * sw}" width="${(t.length * 7.2 + 12) * sw}" height="${16 * sw}" rx="${2 * sw}"/><text x="${x0 + w / 2}" y="${y0 + h / 2 + 3 * sw}" font-size="${12 * sw}">${t}</text></g>`
  }

  private addWall(a: Pt, b: Pt) {
    const w: Wall = { id: uid('w'), a: { ...a }, b: { ...b }, t: this.defaultT(), openings: [] }
    this.lv.walls.push(w)
    this.onChange('commit', 'Draw wall')
    return w
  }

  /** Void tool: an opening in this floor over a double-height space below, railed on its open sides. */
  private addVoid(a: Pt, b: Pt) {
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y)
    if (x1 - x0 < 0.6 || y1 - y0 < 0.6) return
    const v = { id: uid('v'), x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    ;(this.lv.voids ??= []).push(v)
    this.onChange('commit', 'Add void')
    this.select({ kind: 'void', id: v.id })
  }

  /** Room tool: four walls around a rectangle (skipping sides an existing wall already covers) and a name tag. */
  private addRoom(a: Pt, b: Pt) {
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y)
    if (x1 - x0 < 0.6 || y1 - y0 < 0.6) return
    const sides: [Pt, Pt][] = [[{ x: x0, y: y0 }, { x: x1, y: y0 }], [{ x: x1, y: y0 }, { x: x1, y: y1 }], [{ x: x1, y: y1 }, { x: x0, y: y1 }], [{ x: x0, y: y1 }, { x: x0, y: y0 }]]
    let added = 0
    for (const [p, q] of sides) {
      const L = Math.hypot(q.x - p.x, q.y - p.y)
      // already walled if an existing wall lies along this side for most of its length
      // the part of this side that an existing wall runs along (same line, overlapping span)
      const ux = (q.x - p.x) / L, uy = (q.y - p.y) / L
      let covered = 0
      for (const w of this.lv.walls) {
        const off = (pt: Pt) => Math.abs((pt.x - p.x) * uy - (pt.y - p.y) * ux)
        const tol = w.t / 2 + 3 * this.u
        if (off(w.a) > tol || off(w.b) > tol) continue
        const ta = (w.a.x - p.x) * ux + (w.a.y - p.y) * uy, tb = (w.b.x - p.x) * ux + (w.b.y - p.y) * uy
        covered += Math.max(0, Math.min(L, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb)))
      }
      if (covered >= L * 0.9) continue
      this.lv.walls.push({ id: uid('w'), a: p, b: q, t: this.defaultT(), openings: [] })
      added++
    }
    const l = { id: uid('l'), p: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, name: 'Room', type: 'other' as const }
    this.lv.labels.push(l)
    this.onChange('commit', 'Draw room')
    this.select({ kind: 'label', id: l.id })
    return added
  }

  /**
   * Where a new door or window would go: on the nearest wall, centred on the pointer,
   * slid along the wall to stay clear of other openings and the wall ends.
   */
  private placeOpening(q: Pt, kind: 'door' | 'window') {
    const hit = this.hitWall(q, 14)
    if (!hit) return null
    const L = len(hit.w)
    const width = Math.min(L - 0.05, kind === 'door' ? this.opts.doorW : this.opts.windowW)
    if (width < 0.2) return null
    const gap = 0.05
    const busy = hit.w.openings.map((o) => [o.at - o.w / 2 - gap, o.at + o.w / 2 + gap] as const)
    const clash = (at: number) => busy.some(([a, b]) => at + width / 2 > a && at - width / 2 < b)
    const lo = width / 2 + 0.02, hi = L - width / 2 - 0.02
    let at = Math.max(lo, Math.min(hi, hit.s))
    // close to the middle of its clear stretch: snap to the middle
    const fs = freeStretch(hit.w, at, this.lv.walls)
    const mid = (fs.lo + fs.hi) / 2
    let centred = false
    if (fs.hi - fs.lo >= width && Math.abs(at - mid) < Math.max(0.08, 10 * this.u)) { at = mid; centred = true }
    if (clash(at)) {
      // nearest free spot either side
      const cands = busy.flatMap(([a, b]) => [a - width / 2, b + width / 2]).filter((v) => v >= lo && v <= hi && !clash(v))
      if (!cands.length) return { wall: hit.w, at, w: width, blocked: true, centred: false }
      at = cands.sort((m, n) => Math.abs(m - hit.s) - Math.abs(n - hit.s))[0]
      centred = false
    }
    return { wall: hit.w, at, w: width, blocked: false, centred }
  }

  private drawOpeningGhost(q: Pt, kind: 'door' | 'window') {
    const pl = this.placeOpening(q, kind)
    if (!pl) { this.draft.innerHTML = ''; return }
    const a = pointAt(pl.wall, pl.at - pl.w / 2), b = pointAt(pl.wall, pl.at + pl.w / 2)
    this.draft.innerHTML = `<line class="op ghost ${kind}${pl.blocked ? ' blocked' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${Math.max(pl.wall.t + 4 * this.u, 7 * this.u)}"/>` +
      this.measureSvg(a, b, `${pl.w.toFixed(2)} m${pl.centred ? ' · centred' : ''}`) + (pl.blocked ? '' : this.gapTags(pl.wall, pl.at, pl.w))
  }

  /** The clear distance either side of an opening, to the next wall face or opening, as small tags under the wall. */
  private gapTags(w: Wall, at: number, width: number, skip?: string) {
    const fs = freeStretch(w, at, this.lv.walls, skip)
    const L = len(w) || 1
    const nx = -(w.b.y - w.a.y) / L, ny = (w.b.x - w.a.x) / L
    const off = w.t / 2 + 16 * this.u
    const tag = (s0: number, s1: number) => {
      if (s1 - s0 < 0.005) return ''
      const p0 = pointAt(w, s0), p1 = pointAt(w, s1)
      const sh = (p: Pt) => ({ x: p.x + nx * off, y: p.y + ny * off })
      const q0 = sh(p0), q1 = sh(p1)
      return `<line class="gap-line" x1="${q0.x}" y1="${q0.y}" x2="${q1.x}" y2="${q1.y}" stroke-width="${1.2 * this.u}"/>` + this.measureSvg({ x: q0.x, y: q0.y + 12 * this.u }, { x: q1.x, y: q1.y + 12 * this.u }, `${(s1 - s0).toFixed(2)}`)
    }
    return tag(fs.lo, at - width / 2) + tag(at + width / 2, fs.hi)
  }

  /** fine pointer: a keyboard is likely, so typed lengths are offered */
  static keys = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches

  private typedLength() {
    const v = parseFloat(this.typed)
    return this.typed && isFinite(v) && v > 0 ? v : null
  }

  /** The point `d` metres from `a` towards `toward` (to the right if `toward` is on top of `a`). */
  private along(a: Pt, toward: Pt, d: number): Pt {
    const L = Math.hypot(toward.x - a.x, toward.y - a.y)
    const ux = L > 1e-6 ? (toward.x - a.x) / L : 1, uy = L > 1e-6 ? (toward.y - a.y) / L : 0
    return { x: a.x + ux * d, y: a.y + uy * d }
  }

  /**
   * Keys the plan handles itself. While drawing a run of walls: digits, "." and
   * Backspace type an exact length, Enter places it (or ends the run when nothing
   * is typed), Esc clears it. Returns true when the key was used.
   */
  keyInput(e: KeyboardEvent): boolean {
    if (this.tool !== 'wall' || !this.chainLast) return false
    const redraw = () => { if (this.lastQ) this.drawWallDraft(this.lastQ, this.lastFree) }
    if (/^[0-9]$/.test(e.key) || ((e.key === '.' || e.key === ',') && !this.typed.includes('.'))) {
      if (this.typed.length < 7) this.typed += e.key === ',' ? '.' : e.key
      redraw()
      return true
    }
    if (e.key === 'Backspace' && this.typed) { this.typed = this.typed.slice(0, -1); redraw(); return true }
    if (e.key === 'Escape' && this.typed) { this.typed = ''; redraw(); return true }
    if (e.key === 'Enter') {
      const d = this.typedLength()
      this.typed = ''
      if (d === null || d < 0.05) {
        // Enter with nothing typed ends the run, like a double-click
        this.chainStart = this.chainLast = null
        this.draft.innerHTML = ''
        return true
      }
      const from = this.chainLast
      const dirTo = this.ortho(from, this.snap(this.lastQ ?? { x: from.x + 1, y: from.y }).p, this.lastFree)
      const b = this.along(from, dirTo, d)
      const closes = this.chainStart && Math.hypot(b.x - this.chainStart.x, b.y - this.chainStart.y) < 0.02
      this.addWall(from, closes ? { ...this.chainStart! } : b)
      this.chainLast = closes ? null : b
      if (closes) this.chainStart = null
      redraw()
      return true
    }
    return false
  }

  /**
   * Arrow keys: move the selected wall across itself (joined walls stretch with it),
   * slide the selected door or window along its wall, or move the selected name.
   * One undo step per burst of presses.
   */
  nudge(dx: number, dy: number): boolean {
    const s = this.sel
    if (!s || !this.p) return false
    let label = ''
    if (s.kind === 'wall') {
      const w = this.wall(s.id)
      if (!w) return false
      const L = len(w) || 1
      const nx = -(w.b.y - w.a.y) / L, ny = (w.b.x - w.a.x) / L
      const off = dx * nx + dy * ny
      if (Math.abs(off) < 1e-6) return false
      const linked = this.joinedEnds(w)
      w.a = { x: w.a.x + nx * off, y: w.a.y + ny * off }
      w.b = { x: w.b.x + nx * off, y: w.b.y + ny * off }
      for (const l of linked) l.w[l.end] = { x: l.w[l.end].x + nx * off, y: l.w[l.end].y + ny * off }
      label = 'Move wall'
    } else if (s.kind === 'opening') {
      const w = this.wall(s.wallId)
      const o = w?.openings.find((x) => x.id === s.id)
      if (!w || !o) return false
      const L = len(w) || 1
      const along = (dx * (w.b.x - w.a.x) + dy * (w.b.y - w.a.y)) / L
      if (Math.abs(along) < 1e-6) return false
      o.at = Math.max(o.w / 2, Math.min(L - o.w / 2, o.at + along))
      label = 'Move opening'
    } else if (s.kind === 'stair') {
      const st = (this.lv.stairs ?? []).find((x) => x.id === s.id)
      if (!st) return false
      st.x += dx
      st.y += dy
      label = 'Move stair'
    } else if (s.kind === 'label') {
      const l = this.lv.labels.find((x) => x.id === s.id)
      if (!l) return false
      l.p = { x: l.p.x + dx, y: l.p.y + dy }
      label = 'Move name'
    } else if (s.kind === 'void') {
      const v = (this.lv.voids ?? []).find((x) => x.id === s.id)
      if (!v) return false
      v.x += dx
      v.y += dy
      label = 'Move void'
    } else return false
    this.onChange('live')
    clearTimeout(this.nudgeTimer)
    this.nudgeTimer = window.setTimeout(() => this.onChange('commit', label), 450)
    return true
  }

  /** walls run in 15° steps (so across, down and 45° are easy); Shift draws at any angle */
  private ortho(a: Pt, b: Pt, free: boolean): Pt {
    if (free) return b
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    if (L < 1e-6) return b
    const step = Math.PI / 12
    const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / step) * step
    const c = Math.cos(ang), sn = Math.sin(ang)
    // project onto the snapped direction (keeps the end under the pointer as far as possible)
    const d = (b.x - a.x) * c + (b.y - a.y) * sn
    const out = { x: a.x + c * d, y: a.y + sn * d }
    if (Math.abs(c) < 1e-9) out.x = a.x
    if (Math.abs(sn) < 1e-9) out.y = a.y
    return out
  }

  defaultT() {
    if (this.opts.wallT) return this.opts.wallT
    const ts = this.lv.walls.map((w) => w.t).sort((a, b) => a - b)
    return ts.length ? ts[Math.floor(ts.length / 2)] : DEFAULTS.wallT
  }

  /** Plan symbol for an opening: door swing arcs, sliding track, or window panes. */
  private symbol(w: Wall, o: Opening, sw: number) {
    const L = len(w)
    if (L < 1) return ''
    const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
    const nx = -uy, ny = ux
    const P = (s: number, v: number) => `${w.a.x + ux * s + nx * v},${w.a.y + uy * s + ny * v}`
    const st = styleOf(o)
    const s0 = o.at - o.w / 2, s1 = o.at + o.w / 2
    const side = o.side ?? 1
    const f = w.t / 2
    if (o.kind === 'door') {
      const arc = (hs: number, r: number, dir: 1 | -1) => {
        const tip = P(hs, side * (f + r)), end = P(hs + dir * r, side * f)
        const sweep = (dir * side > 0) ? 1 : 0
        return `<path class="sym door-sym" d="M${P(hs, side * f)}L${tip}A${r},${r} 0 0 ${sweep} ${end}" stroke-width="${1.4 * sw}"/>`
      }
      if (st === 'single') return o.hinge === 'b' ? arc(s1, o.w, -1) : arc(s0, o.w, 1)
      if (st === 'double') return arc(s0, o.w / 2, 1) + arc(s1, o.w / 2, -1)
      if (st === 'sliding') {
        const dir = o.hinge === 'b' ? -1 : 1
        return `<path class="sym door-sym" d="M${P(s0 + dir * o.w * 0.5, side * (f + 3 * sw))}L${P(s1 + dir * o.w * 0.5, side * (f + 3 * sw))}" stroke-width="${2.5 * sw}"/>`
      }
      return `<path class="sym door-sym" d="M${P(s0, -f)}L${P(s0, f)}M${P(s1, -f)}L${P(s1, f)}" stroke-width="${1.2 * sw}" stroke-dasharray="${4 * sw} ${3 * sw}"/>`
    }
    // windows: panes / louvre blades across the wall
    const lines: string[] = []
    if (st === 'louvre') for (let k = 1; k < 6; k++) { const ss = s0 + (o.w * k) / 6; lines.push(`M${P(ss - 2 * sw, -f * 0.7)}L${P(ss + 2 * sw, f * 0.7)}`) }
    else if (st === 'sliding') { lines.push(`M${P(s0, -f * 0.3)}L${P(o.at + o.w * 0.08, -f * 0.3)}`, `M${P(o.at - o.w * 0.08, f * 0.3)}L${P(s1, f * 0.3)}`) }
    else lines.push(`M${P(s0, 0)}L${P(s1, 0)}`)
    return `<path class="sym win-sym" d="${lines.join('')}" stroke-width="${1.3 * sw}"/>`
  }

  /** Other walls' ends that touch this wall, so they can follow when it moves. */
  private joinedEnds(w: Wall) {
    const out: { w: Wall; end: 'a' | 'b'; p: Pt }[] = []
    for (const o of this.lv.walls) {
      if (o === w) continue
      for (const end of ['a', 'b'] as const) {
        const pr = projectOnSeg(o[end], w.a, w.b)
        if (pr.d <= Math.max(w.t, o.t) * 0.75 + 0.02) out.push({ w: o, end, p: { ...o[end] } })
      }
    }
    return out
  }

  /** Double-click: ends a wall run, or splits the wall under the pointer (Select tool). */
  private onDouble(q: Pt) {
    if (this.chainLast) { this.chainStart = this.chainLast = null; this.draft.innerHTML = ''; this.drag = null; return true }
    if (this.tool !== 'select') return false
    const hit = this.hitWall(q)
    if (!hit) return false
    this.drag = null
    this.splitWall(hit.w, hit.s)
    return true
  }

  /** Split a wall in two at distance `s` from its start (moved clear of any opening). */
  splitWall(w: Wall, s: number) {
    const L = len(w)
    for (const o of w.openings) if (s > o.at - o.w / 2 && s < o.at + o.w / 2) s = s < o.at ? o.at - o.w / 2 - 0.01 : o.at + o.w / 2 + 0.01
    if (s < 0.05 || s > L - 0.05) return
    const mid = pointAt(w, s)
    const w2: Wall = { id: uid('w'), a: { ...mid }, b: { ...w.b }, t: w.t, openings: w.openings.filter((o) => o.at > s).map((o) => ({ ...o, at: o.at - s })) }
    w.openings = w.openings.filter((o) => o.at < s)
    w.b = { ...mid }
    this.lv.walls.push(w2)
    this.onChange('commit', 'Split wall')
    this.select({ kind: 'wall', id: w2.id })
    this.onHint('Wall split in two. Drag either part, or delete one.')
  }

  /** Flip a door's swing side (or its hinge end). */
  flipOpening(which: 'side' | 'hinge') {
    if (this.sel?.kind !== 'opening') return false
    const o = this.wall(this.sel.wallId)?.openings.find((x) => x.id === (this.sel as { id: string }).id)
    if (!o || o.kind !== 'door') return false
    if (which === 'side') o.side = (o.side ?? 1) === 1 ? -1 : 1
    else o.hinge = o.hinge === 'b' ? 'a' : 'b'
    this.onChange('commit', which === 'side' ? 'Flip door swing' : 'Flip door hinge')
    return true
  }

  /**
   * Trace: from a click on a drawn wall, find its run and thickness in the drawing and
   * return a wall along its centre, with ends snapped onto existing walls.
   */
  private traceAt(qm: Pt): Wall | null {
    // the drawing is read in its own pixels; the wall comes back in metres
    const m = this.m, ox = this.ox, oy = this.oy
    const q = { x: (qm.x - ox) / m, y: (qm.y - oy) / m }
    if (!this.ink) {
      const W = this.ul.w, H = this.ul.h
      const c = document.createElement('canvas')
      c.width = W; c.height = H
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(this.img, 0, 0, W, H)
      const d = g.getImageData(0, 0, W, H).data
      const mask = new Uint8Array(W * H)
      for (let i = 0; i < mask.length; i++) mask[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2] < 128 && d[i * 4 + 3] > 64 ? 1 : 0
      this.ink = { m: mask, W, H }
    }
    const { m: inkM, W, H } = this.ink
    const ink = (x: number, y: number) => { const xi = Math.round(x), yi = Math.round(y); return xi >= 0 && yi >= 0 && xi < W && yi < H && inkM[yi * W + xi] === 1 }
    // start on ink: nearest dark pixel within a few screen px
    let sx = -1, sy = -1
    const r0 = Math.max(2, Math.round(5 * this.u))
    for (let r = 0; r <= r0 && sx < 0; r++) for (let dy = -r; dy <= r && sx < 0; dy++) for (let dx = -r; dx <= r; dx++) if (ink(q.x + dx, q.y + dy)) { sx = q.x + dx; sy = q.y + dy; break }
    if (sx < 0) return null
    const run = (x: number, y: number, ux: number, uy: number, max: number) => { let n = 0; while (n < max && ink(x + ux * (n + 1), y + uy * (n + 1))) n++; return n }
    const span = (x: number, y: number, ux: number, uy: number, max = 4000) => { const a = run(x, y, -ux, -uy, max), b = run(x, y, ux, uy, max); return { a, b, n: a + b + 1 } }
    const h = span(sx, sy, 1, 0), v = span(sx, sy, 0, 1)
    const horiz = h.n >= v.n
    const thick = horiz ? v : h
    if (thick.n < 3 || Math.max(h.n, v.n) < thick.n * 2.5) return null
    // centre line across the thickness
    const c0 = horiz ? sy - thick.a + (thick.n - 1) / 2 : sx - thick.a + (thick.n - 1) / 2
    const T = thick.n
    // walk along the wall while it stays this thick; at a crossing wall, end in its middle;
    // across a gap (door or window) keep going if the same wall carries on within 3 m
    const maxGap = 3 / m
    const thickAt = (sv: number) => {
      const x = horiz ? sv : c0, y = horiz ? c0 : sv
      if (!ink(x, y)) return 0
      return horiz ? span(x, y, 0, 1, T * 4).n : span(x, y, 1, 0, T * 4).n
    }
    const gaps: { g0: number; g1: number }[] = []
    const along = (dir: 1 | -1) => {
      let sv = horiz ? sx : sy, lastGood = sv, crossStart = -1
      for (let i = 0; i < 8000; i++) {
        const ns = sv + dir
        const k = thickAt(ns)
        if (k === 0 || k < T * 0.5) {
          if (crossStart >= 0) break
          // look ahead for the wall to carry on
          let j = 1
          while (j <= maxGap) { const kk = thickAt(ns + dir * j); if (kk >= T * 0.6 && kk <= T * 1.6 && thickAt(ns + dir * (j + 2)) >= T * 0.6) break; j++ }
          if (j > maxGap || j * m < 0.25) break
          gaps.push(dir > 0 ? { g0: lastGood, g1: ns + j } : { g0: ns - j, g1: lastGood })
          sv = ns + dir * j
          lastGood = sv
          continue
        }
        if (k > T * 1.8) { if (crossStart < 0) crossStart = ns } else {
          if (crossStart >= 0) {
            // past a crossing wall: carry on only if this wall really continues (a T or X junction)
            let ok = true
            for (let j = 1; j <= T * 2; j++) { const kk = thickAt(ns + dir * j); if (kk < T * 0.6 || kk > T * 1.6) { ok = false; break } }
            if (!ok) break
            crossStart = -1
          }
          lastGood = ns
        }
        sv = ns
      }
      return crossStart >= 0 ? (crossStart + sv) / 2 : lastGood
    }
    const s0 = along(-1), s1 = along(1)
    if (Math.abs(s1 - s0) * m < 0.2) return null
    let a: Pt = horiz ? { x: s0, y: c0 } : { x: c0, y: s0 }
    let b: Pt = horiz ? { x: s1, y: c0 } : { x: c0, y: s1 }
    // snap the ends onto existing walls (snapping works in metres)
    const sa = this.snap({ x: a.x * m + ox, y: a.y * m + oy }), sb = this.snap({ x: b.x * m + ox, y: b.y * m + oy })
    if (sa.kind === 'end' || sa.kind === 'wall') a = horiz ? { x: (sa.p.x - ox) / m, y: c0 } : { x: c0, y: (sa.p.y - oy) / m }
    if (sb.kind === 'end' || sb.kind === 'wall') b = horiz ? { x: (sb.p.x - ox) / m, y: c0 } : { x: c0, y: (sb.p.y - oy) / m }
    // gaps become openings: thin lines along the gap mean a window, otherwise a door
    const start = horiz ? a.x : a.y
    const openings: Opening[] = gaps.map(({ g0, g1 }): Opening => {
      let hit = 0, n = 0
      for (let sv = g0 + 1; sv < g1; sv++) {
        n++
        for (let o = -T / 2 + 1; o <= T / 2 - 1; o++) if (ink(horiz ? sv : c0 + o, horiz ? c0 + o : sv)) { hit++; break }
      }
      const win = n > 0 && hit / n > 0.6
      const w = g1 - g0
      return win
        ? { id: uid('o'), kind: 'window', at: (g0 + g1) / 2 - start, w, style: 'casement', sill: DEFAULTS.sill, head: DEFAULTS.head }
        : { id: uid('o'), kind: 'door', at: (g0 + g1) / 2 - start, w, style: w * m > 1.25 ? 'double' : 'single', hinge: 'a', side: 1 }
    }).filter((o) => o.at - o.w / 2 >= 0 && o.at + o.w / 2 <= Math.abs((horiz ? b.x : b.y) - start))
    if (s0 > s1) return null
    const wm = wallsToMetres([{ id: uid('w'), a, b, t: T, openings }], m)[0]
    return { ...wm, a: { x: wm.a.x + ox, y: wm.a.y + oy }, b: { x: wm.b.x + ox, y: wm.b.y + oy } }
  }

  /** short message for the status line */
  onHint: (text: string) => void = () => {}

  /**
   * Rule checks shown on the plan: the plot and its building lines on the ground floor
   * (a boundary the house is too close to in red), and rooms that fail, hatched in red with
   * what is wrong.
   */
  flags: { findings: Finding[]; plot: Pt[] | null; buildLine: Pt[] | null; ground: number } | null = null
  private flagsSvg() {
    const f = this.flags!, sw = this.u, li = this.p.active
    const out: string[] = []
    const pts = (ps: Pt[]) => ps.map((q) => `${q.x},${q.y}`).join(' ')
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    if (li === f.ground && f.plot) {
      out.push(`<polygon class="fl-plot" points="${pts(f.plot)}" stroke-width="${2.2 * sw}"/>`)
      if (f.buildLine) out.push(`<polygon class="fl-line" points="${pts(f.buildLine)}" stroke-width="${1.2 * sw}" stroke-dasharray="${8 * sw} ${5 * sw}"/>`)
      for (const x of f.findings) if (x.side) {
        const bad = x.status === 'fail'
        if (bad) out.push(`<line class="fl-bad" x1="${x.side.a.x}" y1="${x.side.a.y}" x2="${x.side.b.x}" y2="${x.side.b.y}" stroke-width="${4 * sw}"/>`)
        const m = { x: (x.side.a.x + x.side.b.x) / 2, y: (x.side.a.y + x.side.b.y) / 2 }
        out.push(`<text class="fl-text${bad ? ' bad' : ''}" x="${m.x}" y="${m.y}" font-size="${11 * sw}" stroke-width="${3 * sw}" text-anchor="middle" dy="${-5 * sw}">${esc(x.title)}</text>`)
      }
    }
    // failing rooms on this floor, each once, with everything wrong with it
    const byRoom = new Map<string, Finding[]>()
    for (const x of f.findings) if (x.room && x.level === li && x.status === 'fail') {
      const k = `${x.room.label.x},${x.room.label.y}`
      byRoom.set(k, [...(byRoom.get(k) ?? []), x])
    }
    for (const xs of byRoom.values()) {
      const r = xs[0].room!
      out.push(`<g class="fl-room">${r.rects.map((q) => `<rect x="${q.x}" y="${q.y}" width="${q.w}" height="${q.h}"/>`).join('')}</g>`)
      xs.forEach((x, i) => out.push(`<text class="fl-text bad" x="${r.label.x}" y="${r.label.y}" font-size="${11 * sw}" stroke-width="${3 * sw}" text-anchor="middle" dy="${(22 + i * 14) * sw}">⚠ ${esc(x.title)}</text>`))
    }
    for (const x of f.findings) if (!x.room && !x.side && x.level === li && x.status === 'fail' && f.plot) {
      // a floor-wide finding (room height): at the plot's front corner
      const q = f.plot[0]
      out.push(`<text class="fl-text bad" x="${q.x}" y="${q.y}" font-size="${11 * sw}" stroke-width="${3 * sw}" dy="${18 * sw}">⚠ ${esc(x.title)}</text>`)
    }
    return out.join('')
  }

  /** a new stair from its foot `a` towards q (quarter turns; Shift: 15° steps) */
  private stairGhost(a: Pt, q: Pt, free: boolean): Stair {
    const d = Math.hypot(q.x - a.x, q.y - a.y)
    const step = free ? Math.PI / 12 : Math.PI / 2
    const dir = d < 0.3 ? -Math.PI / 2 : Math.round(Math.atan2(q.y - a.y, q.x - a.x) / step) * step
    return newStair(a, dir)
  }

  /**
   * A stair on the plan: outline, a line per tread, the walking line with its arrow, and
   * UP at the foot. Drawn from the floor above (`fromBelow`), it reads DN and is dashed.
   */
  private stairSvg(st: Stair, on = false, draft = false, fromBelow?: number) {
    const sw = this.u
    const li = fromBelow ?? this.p.active
    const sh = stairShape(st, storeyRise(this.p, li))
    const pts = (ps: Pt[]) => ps.map((p) => `${p.x},${p.y}`).join(' ')
    const lines = sh.steps.map((q) => `M${q.corners[1].x},${q.corners[1].y}L${q.corners[2].x},${q.corners[2].y}`).join('')
    const path = sh.path
    const end = path[path.length - 1], prev = path[path.length - 2]
    const ang = Math.atan2(end.y - prev.y, end.x - prev.x), ah = 0.25
    const head = `M${end.x - ah * Math.cos(ang - 0.45)},${end.y - ah * Math.sin(ang - 0.45)}L${end.x},${end.y}L${end.x - ah * Math.cos(ang + 0.45)},${end.y - ah * Math.sin(ang + 0.45)}`
    const lab = fromBelow !== undefined ? 'DN' : 'UP'
    const t = path[0]
    const noAbove = fromBelow === undefined && levelAbove(this.p, this.p.active) === undefined
    return `<g class="stair${on ? ' on' : ''}${draft ? ' draft' : ''}${fromBelow !== undefined ? ' below' : ''}" data-stair="${draft || fromBelow !== undefined ? '' : st.id}">` +
      `<polygon class="st-fill" points="${pts(sh.outline)}"/>` +
      `<path class="st-treads" d="${lines}" stroke-width="${1 * sw}"/>` +
      `<polygon class="st-edge" points="${pts(sh.outline)}" stroke-width="${1.6 * sw}"/>` +
      `<polyline class="st-path" points="${pts(path)}" stroke-width="${1.3 * sw}"/><path class="st-path" d="${head}" stroke-width="${1.3 * sw}"/>` +
      `<text x="${t.x}" y="${t.y}" font-size="${11 * sw}" stroke-width="${3 * sw}" text-anchor="middle" dy="${-5 * sw}">${lab}${noAbove ? '?' : ''}</text></g>`
  }

  /** signed distance of q from the line a→b, to its left */
  private dimOffset(a: Pt, b: Pt, q: Pt) {
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return ((q.x - a.x) * -(b.y - a.y) + (q.y - a.y) * (b.x - a.x)) / L
  }

  /** a placed dimension as drawn: extension lines, the line, ticks and the figure in mm */
  private dimSvg(dl: DimLine, on = false, draft = false) {
    const sw = this.u
    const L = Math.hypot(dl.b.x - dl.a.x, dl.b.y - dl.a.y)
    if (L < 1e-6) return ''
    const ux = (dl.b.x - dl.a.x) / L, uy = (dl.b.y - dl.a.y) / L, nx = -uy, ny = ux
    const A = { x: dl.a.x + nx * dl.off, y: dl.a.y + ny * dl.off }, B = { x: dl.b.x + nx * dl.off, y: dl.b.y + ny * dl.off }
    const s = Math.sign(dl.off) || 1, g = 4 * sw, over = 4 * sw, t = 4 * sw
    const ext = (p: Pt, q: Pt) => `M${p.x + nx * s * g},${p.y + ny * s * g}L${q.x + nx * s * over},${q.y + ny * s * over}`
    const tick = (p: Pt) => `M${p.x - (ux - nx) * t},${p.y - (uy - ny) * t}L${p.x + (ux - nx) * t},${p.y + (uy - ny) * t}`
    let ang = (Math.atan2(uy, ux) * 180) / Math.PI
    if (ang > 90.01) ang -= 180
    else if (ang < -89.99) ang += 180
    const c = { x: (A.x + B.x) / 2 + nx * s * 6 * sw, y: (A.y + B.y) / 2 + ny * s * 6 * sw }
    return `<g class="dimln${on ? ' on' : ''}${draft ? ' draft' : ''}" data-dim="${draft ? '' : dl.id}">` +
      `<path class="hit" d="M${A.x},${A.y}L${B.x},${B.y}" stroke-width="${12 * sw}"/>` +
      `<path d="${ext(dl.a, A)}${ext(dl.b, B)}M${A.x},${A.y}L${B.x},${B.y}" stroke-width="${1.1 * sw}"/>` +
      `<path d="${tick(A)}${tick(B)}" stroke-width="${2 * sw}"/>` +
      `<text x="${c.x}" y="${c.y}" font-size="${12 * sw}" stroke-width="${3 * sw}" text-anchor="middle" dominant-baseline="middle" transform="rotate(${ang} ${c.x} ${c.y})">${Math.round(L * 1000)}</text></g>`
  }

  private drawDimDraft(q: Pt, free = false) {
    if (!this.dimA) { this.draft.innerHTML = this.guidesSvg(this.snap(q)); return }
    if (!this.dimB) {
      const b = this.ortho(this.dimA, this.snap(q).p, free)
      this.draft.innerHTML = this.dimSvg({ id: '', a: this.dimA, b, off: 0 }, false, true)
      return
    }
    this.draft.innerHTML = this.dimSvg({ id: '', a: this.dimA, b: this.dimB, off: this.dimOffset(this.dimA, this.dimB, q) }, false, true)
  }

  /** The tape's far end: snapped to walls, and to 15° steps with Shift. */
  private tapeEnd(a: Pt, q: Pt, steps: boolean) {
    const p = this.snap(q).p
    return steps ? this.ortho(a, p, false) : p
  }

  /** Tape measure: a dashed line with its length, and its run across and down when it is slanted. */
  private drawTape(a: Pt, b: Pt) {
    const sw = this.u
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y)
    const m = Math.hypot(dx, dy)
    const slanted = dx > 0.02 && dy > 0.02
    const text = `${m.toFixed(2)} m${slanted ? ` · ↔ ${dx.toFixed(2)} · ↕ ${dy.toFixed(2)}` : ''}`
    this.draft.innerHTML = `<line class="tape" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${2 * sw}"/>` +
      `<circle class="tape-end" cx="${a.x}" cy="${a.y}" r="${4 * sw}" stroke-width="${1.2 * sw}"/><circle class="tape-end" cx="${b.x}" cy="${b.y}" r="${4 * sw}" stroke-width="${1.2 * sw}"/>` +
      (m > 0.01 ? this.measureSvg(a, b, text) : '')
  }

  private drawScale(a: Pt, b: Pt) {
    const sw = this.u
    this.draft.innerHTML = `<line class="scale-line" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${2.5 * sw}"/><circle class="scale-pt" cx="${a.x}" cy="${a.y}" r="${6 * sw}"/><circle class="scale-pt" cx="${b.x}" cy="${b.y}" r="${6 * sw}"/>`
  }
}
