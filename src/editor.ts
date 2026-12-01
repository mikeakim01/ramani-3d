import type { Project, Pt, Room, Wall } from './types'
import { DEFAULTS, len, pointAt, projectOnSeg, roomColor, uid } from './types'

export type Tool = 'select' | 'wall' | 'door' | 'window' | 'scale' | 'label' | 'pan' | 'entrance'
export type Focus = 'none' | 'scale' | 'walls' | 'openings' | 'rooms' | 'entrance'
export type Sel =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; wallId: string; id: string }
  | { kind: 'label'; id: string }
  | { kind: 'room'; id: string }
  | null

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
  private drag: null | { type: 'pan'; x: number; y: number; tx: number; ty: number } | { type: 'wall'; a: Pt } | { type: 'end'; wallId: string; end: 'a' | 'b' } | { type: 'opening'; wallId: string; id: string } | { type: 'label'; id: string } = null
  private scaleA: Pt | null = null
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
    this.draft.innerHTML = ''
    this.el.dataset.tool = t
    this.render()
  }

  select(s: Sel) {
    this.sel = s
    this.render()
    this.onSelect(s)
  }

  setPlanOpacity(o: number) { this.img.style.opacity = String(o) }
  setFocus(f: Focus) { this.el.dataset.focus = f }
  setScanning(on: boolean) { this.el.classList.toggle('scanning', on) }

  fit() {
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
        case 'wall':
          this.drag = { type: 'wall', a: this.snapPt(q) }
          return
        case 'door':
        case 'window': {
          const hit = this.hitWall(q, 14)
          if (!hit) return
          const width = Math.min(len(hit.w) - 4, (this.tool === 'door' ? DEFAULTS.door : DEFAULTS.window) / this.p.scale)
          const at = Math.max(width / 2 + 1, Math.min(len(hit.w) - width / 2 - 1, hit.s))
          const o = { id: uid('o'), kind: this.tool, at, w: width }
          hit.w.openings.push(o)
          this.onChange('commit')
          this.select({ kind: 'opening', wallId: hit.w.id, id: o.id })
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
      if (!d) return
      if (d.type === 'pan') {
        this.autoFit = false
        this.tx = d.tx + e.clientX - d.x
        this.ty = d.ty + e.clientY - d.y
        this.apply()
      } else if (d.type === 'wall') {
        const b = this.ortho(d.a, this.snapPt(q), e.shiftKey)
        const t = this.defaultT()
        this.draft.innerHTML = `<line class="wall draft" x1="${d.a.x}" y1="${d.a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${t}"/><text class="measure" x="${(d.a.x + b.x) / 2}" y="${(d.a.y + b.y) / 2 - 10 / this.z}" font-size="${13 / this.z}">${(Math.hypot(b.x - d.a.x, b.y - d.a.y) * this.p.scale).toFixed(2)} m</text>`
      } else if (d.type === 'end') {
        const w = this.wall(d.wallId)!
        const other = d.end === 'a' ? w.b : w.a
        w[d.end] = this.ortho(other, this.snapPt(q, w.id), e.shiftKey)
        for (const o of w.openings) o.at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, o.at))
        this.onChange('live')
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
        const b = this.ortho(d.a, this.snapPt(this.toImg(e)), e.shiftKey)
        this.draft.innerHTML = ''
        if (Math.hypot(b.x - d.a.x, b.y - d.a.y) * this.p.scale > 0.2) {
          const w: Wall = { id: uid('w'), a: d.a, b, t: this.defaultT(), openings: [] }
          this.p.walls.push(w)
          this.onChange('commit')
          this.select({ kind: 'wall', id: w.id })
        }
      } else if (d.type === 'end' || d.type === 'opening' || d.type === 'label') this.onChange('commit')
    }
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

  /** snap to an existing wall end within 12 screen px */
  private snapPt(q: Pt, skip?: string): Pt {
    const r = 12 / this.z
    let best: Pt | null = null, bd = r
    for (const w of this.p.walls) {
      if (w.id === skip) continue
      for (const e of [w.a, w.b]) { const d = Math.hypot(e.x - q.x, e.y - q.y); if (d < bd) { bd = d; best = e } }
    }
    return best ? { ...best } : q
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
