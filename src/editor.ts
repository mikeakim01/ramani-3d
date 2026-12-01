import type { Project, Pt, Room, Wall } from './types'
import { DEFAULTS, len, pointAt, projectOnSeg, roomColor, uid } from './types'

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'scale' | 'label' | 'pan' | 'entrance'
export type Focus = 'none' | 'scale' | 'walls' | 'openings' | 'rooms' | 'entrance'
export type Sel =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; wallId: string; id: string }
  | { kind: 'label'; id: string }
  | { kind: 'room'; id: string }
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
  private drag: null | { type: 'pan'; x: number; y: number; tx: number; ty: number } | { type: 'wall'; a: Pt; sx: number; sy: number } | { type: 'room'; a: Pt } | { type: 'end'; wallId: string; end: 'a' | 'b' } | { type: 'opening'; wallId: string; id: string } | { type: 'label'; id: string } = null
  private scaleA: Pt | null = null
  /** click-to-chain wall drawing: first and last point of the run */
  private chainStart: Pt | null = null
  private chainLast: Pt | null = null
  private pointers = new Map<number, { x: number; y: number }>()
  private pinch: { d: number; z: number; cx: number; cy: number } | null = null
  /** keep the drawing fitted to the pane until the user pans or zooms */
  private autoFit = true
  /** called with 'live' while dragging and 'commit' when an edit is done */
  onChange: (kind: 'live' | 'commit') => void = () => {}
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

  setProject(p: Project, rooms: Room[], fit = false) {
    const imgChanged = this.p?.image !== p.image
    this.p = p
    this.rooms = rooms
    if (imgChanged) {
      if (p.image) this.img.src = p.image
      else this.img.removeAttribute('src')
    }
    this.img.style.width = `${p.imgW}px`
    this.img.style.height = `${p.imgH}px`
    this.svg.setAttribute('viewBox', `0 0 ${p.imgW} ${p.imgH}`)
    this.svg.setAttribute('width', String(p.imgW))
    this.svg.setAttribute('height', String(p.imgH))
    this.svg.style.width = `${p.imgW}px`
    this.svg.style.height = `${p.imgH}px`
    if (fit) this.fit()
    this.render()
  }

  setTool(t: Tool) {
    this.tool = t
    this.scaleA = null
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
    if (!this.chainLast && !this.scaleA && !this.drag) return false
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
    this.z = Math.min(W / this.p.imgW, H / this.p.imgH) * 0.94
    this.tx = (W - this.p.imgW * this.z) / 2
    this.ty = (H - this.p.imgH * this.z) / 2
    this.apply()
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

  private toImg(e: { clientX: number; clientY: number }): Pt {
    const r = this.el.getBoundingClientRect()
    return { x: (e.clientX - r.left - this.tx) / this.z, y: (e.clientY - r.top - this.ty) / this.z }
  }

  // ---------------------------------------------------------------- render
  render() {
    if (!this.p) return
    const p = this.p
    const sw = 1 / this.z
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
    for (const w of p.walls) {
      const on = this.sel?.kind === 'wall' && this.sel.id === w.id ? ' on' : ''
      parts.push(`<line class="wall${on}" data-wall="${w.id}" x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke-width="${Math.max(w.t, 3 * sw)}"/>`)
      for (const o of w.openings) {
        const a = pointAt(w, o.at - o.w / 2), b = pointAt(w, o.at + o.w / 2)
        const oon = (this.sel?.kind === 'opening' && this.sel.id === o.id ? ' on' : '') + (this.candidates.has(o.id) ? ' cand' : '') + (this.entranceId === o.id ? ' entrance' : '')
        parts.push(`<line class="op ${o.kind}${oon}" data-op="${o.id}" data-wall="${w.id}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${Math.max(w.t + 2 * sw, 5 * sw)}"/>`)
      }
      if (on) for (const q of [w.a, w.b]) parts.push(`<circle class="handle" cx="${q.x}" cy="${q.y}" r="${7 * sw}" stroke-width="${2 * sw}"/>`)
    }
    // main entrance marker
    for (const w of p.walls) for (const o of w.openings) {
      if (o.id !== this.entranceId && !this.candidates.has(o.id)) continue
      const c = pointAt(w, o.at)
      const main = o.id === this.entranceId
      parts.push(`<g class="ent-mark${main ? ' main' : ''}" data-op="${o.id}" data-wall="${w.id}"><circle cx="${c.x}" cy="${c.y}" r="${Math.max(o.w * 0.75, 16 * sw)}" stroke-width="${2.5 * sw}"/>${main ? `<text x="${c.x}" y="${c.y - Math.max(o.w * 0.75, 16 * sw) - 6 * sw}" font-size="${12 * sw}" stroke-width="${3 * sw}">ENTRANCE</text>` : ''}</g>`)
    }
    parts.push('</g><g class="labels">')
    for (const l of p.labels) {
      const on = this.sel?.kind === 'label' && this.sel.id === l.id ? ' on' : ''
      const fs = 13 * sw
      parts.push(`<g class="lbl${on}" data-label="${l.id}" transform="translate(${l.p.x},${l.p.y})"><circle r="${5 * sw}" stroke-width="${1.5 * sw}" fill="${roomColor(l.type)}"/><text x="${8 * sw}" y="${4 * sw}" font-size="${fs}" stroke-width="${3 * sw}">${esc(l.name)}</text></g>`)
    }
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
      const q = this.toImg(e)
      if (e.button === 1 || this.tool === 'pan' || (e.button === 0 && e.altKey)) {
        this.drag = { type: 'pan', x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty }
        return
      }
      const target = e.target as Element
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
          const op = target.closest('[data-op]') as SVGElement | null
          if (op) { this.select({ kind: 'opening', wallId: op.dataset.wall!, id: op.dataset.op! }); this.drag = { type: 'opening', wallId: op.dataset.wall!, id: op.dataset.op! }; return }
          const hit = this.hitWall(q)
          if (hit) { this.select({ kind: 'wall', id: hit.w.id }); return }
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
            const closes = this.chainStart && Math.hypot(b.x - this.chainStart.x, b.y - this.chainStart.y) < 10 / this.z
            if (Math.hypot(b.x - this.chainLast.x, b.y - this.chainLast.y) * this.p.scale > 0.2) {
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
        case 'door':
        case 'window': {
          const pl = this.placeOpening(q, this.tool)
          if (!pl || pl.blocked) return
          const o = { id: uid('o'), kind: this.tool, at: pl.at, w: pl.w }
          pl.wall.openings.push(o)
          this.onChange('commit')
          this.select({ kind: 'opening', wallId: pl.wall.id, id: o.id })
          return
        }
        case 'scale': {
          if (!this.scaleA) { this.scaleA = q; this.drawScale(q, q); return }
          const d = Math.hypot(q.x - this.scaleA.x, q.y - this.scaleA.y)
          this.drawScale(this.scaleA, q)
          this.scaleA = null
          if (d > 4) this.onScalePicked(d)
          return
        }
        case 'entrance': {
          const mark = target.closest('[data-op]') as SVGElement | null
          if (mark && this.candidates.has(mark.dataset.op!)) { this.onPickEntrance(mark.dataset.wall!, mark.dataset.op!); return }
          // nearest candidate door within reach
          let best: { w: string; o: string; d: number } | null = null
          for (const w of this.p.walls) for (const o of w.openings) {
            if (!this.candidates.has(o.id)) continue
            const c = pointAt(w, o.at)
            const d = Math.hypot(c.x - q.x, c.y - q.y)
            if (d < Math.max(o.w, 40 / this.z) && (!best || d < best.d)) best = { w: w.id, o: o.id, d }
          }
          if (best) this.onPickEntrance(best.w, best.o)
          else this.drag = { type: 'pan', x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty }
          return
        }
        case 'label': {
          const l = { id: uid('l'), p: q, name: 'Room', type: 'other' as const }
          this.p.labels.push(l)
          this.onChange('commit')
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
      const q = this.toImg(e)
      if (this.tool === 'scale' && this.scaleA) { this.drawScale(this.scaleA, q); return }
      const d = this.drag
      if (!d) {
        // hover previews: where a wall would start or continue, where a door or window would go
        if (this.tool === 'wall' || this.tool === 'room') this.drawWallDraft(q, e.shiftKey)
        else if (this.tool === 'door' || this.tool === 'window') this.drawOpeningGhost(q, this.tool)
        return
      }
      if (d.type === 'pan') {
        this.autoFit = false
        this.tx = d.tx + e.clientX - d.x
        this.ty = d.ty + e.clientY - d.y
        this.apply()
      } else if (d.type === 'wall') {
        this.drawWallDraft(q, e.shiftKey, d.a)
      } else if (d.type === 'room') {
        this.drawRoomDraft(d.a, this.snap(q).p)
      } else if (d.type === 'end') {
        const w = this.wall(d.wallId)!
        const other = d.end === 'a' ? w.b : w.a
        const sn = this.snap(q, w.id)
        w[d.end] = this.ortho(other, sn.p, e.shiftKey)
        for (const o of w.openings) o.at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, o.at))
        this.onChange('live')
        this.draft.innerHTML = this.guidesSvg(sn) + this.measureSvg(other, w[d.end])
      } else if (d.type === 'opening') {
        const w = this.wall(d.wallId)!
        const o = w.openings.find((x) => x.id === d.id)!
        o.at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, projectOnSeg(q, w.a, w.b).s))
        this.onChange('live')
      } else if (d.type === 'label') {
        const l = this.p.labels.find((x) => x.id === d.id)!
        l.p = q
        this.render()
      }
    })

    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId)
      if (this.pointers.size < 2) this.pinch = null
      const d = this.drag
      this.drag = null
      if (!d || !this.p) return
      if (d.type === 'wall') {
        const b = this.ortho(d.a, this.snap(this.toImg(e)).p, e.shiftKey)
        this.draft.innerHTML = ''
        const clicked = Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5
        if (clicked) {
          // a click (no drag) starts a run of walls: click point to point
          this.chainStart = this.chainLast = d.a
          this.drawWallDraft(this.toImg(e), e.shiftKey)
        } else if (Math.hypot(b.x - d.a.x, b.y - d.a.y) * this.p.scale > 0.2) {
          const w = this.addWall(d.a, b)
          this.select({ kind: 'wall', id: w.id })
        }
      } else if (d.type === 'room') {
        const b = this.snap(this.toImg(e)).p
        this.draft.innerHTML = ''
        this.addRoom(d.a, b)
      } else if (d.type === 'end' || d.type === 'opening' || d.type === 'label') this.onChange('commit')
    }
    el.addEventListener('dblclick', () => { if (this.chainLast) { this.chainStart = this.chainLast = null; this.draft.innerHTML = '' } })
    el.addEventListener('pointerleave', () => { if (!this.drag && !this.chainLast && !this.scaleA) this.draft.innerHTML = '' })
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  private wall(id: string) { return this.p.walls.find((w) => w.id === id) }

  private hitWall(q: Pt, extra = 6) {
    let best: { w: Wall; d: number; s: number } | null = null
    for (const w of this.p.walls) {
      const pr = projectOnSeg(q, w.a, w.b)
      if (pr.d <= Math.max(w.t / 2, 4 / this.z) + extra / this.z && (!best || pr.d < best.d)) best = { w, d: pr.d, s: pr.s }
    }
    return best
  }

  /**
   * Snapping for drawing, in order: an existing wall end; a point on an existing wall
   * (T-junctions); lining up with wall ends across or down (with a guide line).
   */
  private snap(q: Pt, skip?: string): Snap {
    const r = 12 / this.z
    let best: Pt | null = null, bd = r
    for (const w of this.p.walls) {
      if (w.id === skip) continue
      for (const e of [w.a, w.b]) { const d = Math.hypot(e.x - q.x, e.y - q.y); if (d < bd) { bd = d; best = e } }
    }
    if (best) return { p: { ...best }, kind: 'end', guides: [] }
    let on: Pt | null = null
    bd = r
    for (const w of this.p.walls) {
      if (w.id === skip) continue
      const pr = projectOnSeg(q, w.a, w.b)
      if (pr.d < bd) { bd = pr.d; on = pointAt(w, pr.s) }
    }
    if (on) return { p: on, kind: 'wall', guides: [] }
    // line up with wall ends
    const p = { ...q }
    const guides: [Pt, Pt][] = []
    let bx = r, by = r, gx: Pt | null = null, gy: Pt | null = null
    for (const w of this.p.walls) {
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
    const sw = 1 / this.z
    const g = sn.guides.map(([a, b]) => `<line class="guide" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${1.2 * sw}" stroke-dasharray="${6 * sw} ${4 * sw}"/>`).join('')
    const mark = sn.kind === 'end'
      ? `<rect class="snap-mark" x="${sn.p.x - 6 * sw}" y="${sn.p.y - 6 * sw}" width="${12 * sw}" height="${12 * sw}" stroke-width="${2 * sw}"/>`
      : sn.kind === 'wall'
        ? `<path class="snap-mark" d="M${sn.p.x - 7 * sw},${sn.p.y}L${sn.p.x},${sn.p.y - 7 * sw}L${sn.p.x + 7 * sw},${sn.p.y}L${sn.p.x},${sn.p.y + 7 * sw}Z" stroke-width="${2 * sw}"/>`
        : `<circle class="snap-mark free" cx="${sn.p.x}" cy="${sn.p.y}" r="${4 * sw}" stroke-width="${1.5 * sw}"/>`
    return g + mark
  }

  private measureSvg(a: Pt, b: Pt) {
    const sw = 1 / this.z
    const m = Math.hypot(b.x - a.x, b.y - a.y) * this.p.scale
    if (m < 0.05) return ''
    const t = `${m.toFixed(2)} m`
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2 - 12 * sw
    return `<g class="measure-tag"><rect x="${x - (t.length * 3.6 + 6) * sw}" y="${y - 11 * sw}" width="${(t.length * 7.2 + 12) * sw}" height="${16 * sw}" rx="${2 * sw}"/><text x="${x}" y="${y + 1 * sw}" font-size="${12 * sw}">${t}</text></g>`
  }

  /** Wall tool preview: snap marker and guides, plus the wall being drawn (drag or run). */
  private drawWallDraft(q: Pt, free: boolean, from: Pt | null = this.chainLast) {
    const sn = this.snap(q)
    let html = ''
    if (from) {
      const b = this.ortho(from, sn.p, free)
      html += `<line class="wall draft" x1="${from.x}" y1="${from.y}" x2="${b.x}" y2="${b.y}" stroke-width="${this.defaultT()}"/>` + this.measureSvg(from, b)
      if (this.chainStart && this.chainLast) html += `<circle class="chain-start" cx="${this.chainStart.x}" cy="${this.chainStart.y}" r="${8 / this.z}" stroke-width="${2 / this.z}"/>`
    }
    this.draft.innerHTML = html + this.guidesSvg(sn)
  }

  private drawRoomDraft(a: Pt, b: Pt) {
    const sw = 1 / this.z
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
    const t = `${(w * this.p.scale).toFixed(2)} × ${(h * this.p.scale).toFixed(2)} m · ${(w * h * this.p.scale ** 2).toFixed(1)} m²`
    this.draft.innerHTML = `<rect class="room-draft" x="${x0}" y="${y0}" width="${w}" height="${h}" stroke-width="${this.defaultT()}"/>` +
      `<g class="measure-tag"><rect x="${x0 + w / 2 - (t.length * 3.6 + 6) * sw}" y="${y0 + h / 2 - 9 * sw}" width="${(t.length * 7.2 + 12) * sw}" height="${16 * sw}" rx="${2 * sw}"/><text x="${x0 + w / 2}" y="${y0 + h / 2 + 3 * sw}" font-size="${12 * sw}">${t}</text></g>`
  }

  private addWall(a: Pt, b: Pt) {
    const w: Wall = { id: uid('w'), a: { ...a }, b: { ...b }, t: this.defaultT(), openings: [] }
    this.p.walls.push(w)
    this.onChange('commit')
    return w
  }

  /** Room tool: four walls around a rectangle (skipping sides an existing wall already covers) and a name tag. */
  private addRoom(a: Pt, b: Pt) {
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y)
    if ((x1 - x0) * this.p.scale < 0.6 || (y1 - y0) * this.p.scale < 0.6) return
    const sides: [Pt, Pt][] = [[{ x: x0, y: y0 }, { x: x1, y: y0 }], [{ x: x1, y: y0 }, { x: x1, y: y1 }], [{ x: x1, y: y1 }, { x: x0, y: y1 }], [{ x: x0, y: y1 }, { x: x0, y: y0 }]]
    let added = 0
    for (const [p, q] of sides) {
      const L = Math.hypot(q.x - p.x, q.y - p.y)
      // already walled if an existing wall lies along this side for most of its length
      // the part of this side that an existing wall runs along (same line, overlapping span)
      const ux = (q.x - p.x) / L, uy = (q.y - p.y) / L
      let covered = 0
      for (const w of this.p.walls) {
        const off = (pt: Pt) => Math.abs((pt.x - p.x) * uy - (pt.y - p.y) * ux)
        const tol = w.t / 2 + 3 / this.z
        if (off(w.a) > tol || off(w.b) > tol) continue
        const ta = (w.a.x - p.x) * ux + (w.a.y - p.y) * uy, tb = (w.b.x - p.x) * ux + (w.b.y - p.y) * uy
        covered += Math.max(0, Math.min(L, Math.max(ta, tb)) - Math.max(0, Math.min(ta, tb)))
      }
      if (covered >= L * 0.9) continue
      this.p.walls.push({ id: uid('w'), a: p, b: q, t: this.defaultT(), openings: [] })
      added++
    }
    const l = { id: uid('l'), p: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, name: 'Room', type: 'other' as const }
    this.p.labels.push(l)
    this.onChange('commit')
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
    const width = Math.min(L - 4, (kind === 'door' ? DEFAULTS.door : DEFAULTS.window) / this.p.scale)
    if (width < 6) return null
    const gap = 0.05 / this.p.scale
    const busy = hit.w.openings.map((o) => [o.at - o.w / 2 - gap, o.at + o.w / 2 + gap] as const)
    const clash = (at: number) => busy.some(([a, b]) => at + width / 2 > a && at - width / 2 < b)
    const lo = width / 2 + 1, hi = L - width / 2 - 1
    let at = Math.max(lo, Math.min(hi, hit.s))
    if (clash(at)) {
      // nearest free spot either side
      const cands = busy.flatMap(([a, b]) => [a - width / 2, b + width / 2]).filter((v) => v >= lo && v <= hi && !clash(v))
      if (!cands.length) return { wall: hit.w, at, w: width, blocked: true }
      at = cands.sort((m, n) => Math.abs(m - hit.s) - Math.abs(n - hit.s))[0]
    }
    return { wall: hit.w, at, w: width, blocked: false }
  }

  private drawOpeningGhost(q: Pt, kind: 'door' | 'window') {
    const pl = this.placeOpening(q, kind)
    if (!pl) { this.draft.innerHTML = ''; return }
    const a = pointAt(pl.wall, pl.at - pl.w / 2), b = pointAt(pl.wall, pl.at + pl.w / 2)
    this.draft.innerHTML = `<line class="op ghost ${kind}${pl.blocked ? ' blocked' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${Math.max(pl.wall.t + 4 / this.z, 7 / this.z)}"/>` + this.measureSvg(a, b)
  }

  /** keep walls horizontal or vertical unless Shift is held */
  private ortho(a: Pt, b: Pt, free: boolean): Pt {
    if (free) return b
    return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y }
  }

  defaultT() {
    const ts = this.p.walls.map((w) => w.t).sort((a, b) => a - b)
    return ts.length ? ts[Math.floor(ts.length / 2)] : DEFAULTS.wallT / this.p.scale
  }

  private drawScale(a: Pt, b: Pt) {
    const sw = 1 / this.z
    this.draft.innerHTML = `<line class="scale-line" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${2.5 * sw}"/><circle class="scale-pt" cx="${a.x}" cy="${a.y}" r="${6 * sw}"/><circle class="scale-pt" cx="${b.x}" cy="${b.y}" r="${6 * sw}"/>`
  }
}
