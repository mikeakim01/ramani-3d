/**
 * Drawing sheets at a true scale, each with a border, a title block, a north arrow, a scale
 * bar and general notes: a floor plan per page (A-101 …), the roof plan, then the
 * elevations (A-201 …) and sections (A-301 …), as many to a page as fit at the plans'
 * scale. The scale is chosen to fit the paper (1:50, 1:100, 1:200 …) unless one is asked for.
 */
import type { Project } from '../model'
import { planDrawing, type PlanDrawing, type Weight } from './plan'
import { stairsOnPlan, underlayOf, levelsByHeight } from '../build/levels'
import { cutMarks, elevationDrawing, roofPlanDrawing, sectionCuts, sectionDrawing, type ViewDrawing } from './views'
import { locationPlanDrawing, permitData, plotLabel, sitePlanDrawing } from './permit'
import { Page, pdfFile, type P } from './pdf'

export type Paper = 'A1' | 'A2' | 'A3' | 'A4'
export const PAPERS: Record<Paper, [number, number]> = { A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210] }
export const SCALES = [20, 50, 100, 200, 250, 500, 1000]
/** the scales architects use for plans, tried in order when fitting */
const AUTO = [50, 100, 200, 500, 1000]

export interface SheetOptions {
  paper: Paper
  /** 'auto' picks the largest scale that fits */
  scale: number | 'auto'
  project: string
  client: string
  location: string
  drawnBy: string
  checkedBy: string
  /** sheet numbers: prefix + 101, 102 … */
  numberPrefix: string
  revision: string
  date: string
  /** degrees clockwise from the top of the sheet */
  north: number
  dims: boolean
  rooms: boolean
  areas: boolean
  /** which levels, by index; all when empty */
  levels: number[]
  /** which drawings (older saved options lack these: all) */
  plans?: boolean
  roofPlan?: boolean
  elevations?: boolean
  sections?: boolean
  /** a permit set: cover sheet with the site data and rule checks, location and site plans, sections at 1:50 */
  permit?: boolean
}

export const defaultSheetOptions = (p: Project): SheetOptions => ({
  paper: 'A3', scale: 'auto', project: p.name || 'Untitled project', client: '', location: '', drawnBy: '', checkedBy: '',
  numberPrefix: 'A-', revision: '—', date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
  north: 0, dims: true, rooms: true, areas: true, levels: [], plans: true, roofPlan: true, elevations: true, sections: true,
})

const W: Record<Weight, number> = { fine: 0.13, thin: 0.18, medium: 0.25, thick: 0.5 }
const MARGIN = 10, BIND = 20, TB = 72

/** the printable drawing area (left of the title block), mm */
export function drawingArea(paper: Paper) {
  const [w, h] = PAPERS[paper]
  return { x0: BIND, y0: MARGIN, x1: w - MARGIN - TB - 4, y1: h - MARGIN }
}

/** the plan of a level at the scale that fits the area, leaving room for its title */
export function fitScale(p: Project, levelIndex: number, o: SheetOptions): { scale: number; d: PlanDrawing } {
  const a = drawingArea(o.paper)
  const aw = a.x1 - a.x0 - 16, ah = a.y1 - a.y0 - 34
  const lv = p.levels[levelIndex]
  const ground = levelsByHeight(p).find((i) => p.levels[i].walls.length)
  const cuts = o.sections !== false && levelIndex === ground ? sectionCuts(p) : []
  const draw = (s: number) => {
    const d = planDrawing(lv, underlayOf(p, lv), { scale: s, dims: o.dims, rooms: o.rooms, areas: o.areas, stairs: stairsOnPlan(p, levelIndex) })
    if (cuts.length) cutMarks(d, cuts, s)
    return d
  }
  return fitTo(draw, aw, ah, o.scale)
}

/** the largest of the usual scales at which a drawing fits w × h mm (or the scale asked for) */
function fitTo<D extends PlanDrawing>(draw: (s: number) => D, aw: number, ah: number, want: number | 'auto'): { scale: number; d: D } {
  if (want !== 'auto') return { scale: want, d: draw(want) }
  for (const s of AUTO) {
    const d = draw(s)
    const wmm = ((d.extent.x1 - d.extent.x0) * 1000) / s, hmm = ((d.extent.y1 - d.extent.y0) * 1000) / s
    if (wmm <= aw && hmm <= ah) return { scale: s, d }
  }
  const s = AUTO[AUTO.length - 1]
  return { scale: s, d: draw(s) }
}

const levelTitle = (name: string) => {
  const n = name.trim()
  return (/plan$/i.test(n) ? n : /floor|level|storey|basement|roof/i.test(n) ? `${n} plan` : `${n} floor plan`).toUpperCase()
}

/** wrap text into lines no wider than `w` mm */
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

function northArrow(pg: Page, c: P, deg: number) {
  const r = 7, a = (deg * Math.PI) / 180
  const rot = (x: number, y: number): P => ({ x: c.x + x * Math.cos(a) - y * Math.sin(a), y: c.y + x * Math.sin(a) + y * Math.cos(a) })
  pg.pen(0.25).circle(c, r)
  pg.fillColor([0, 0, 0]).shapes([[rot(0, -r + 0.5), rot(2.6, r * 0.45), rot(0, r * 0.15)]], 'B*')
  pg.fillColor([1, 1, 1]).shapes([[rot(0, -r + 0.5), rot(-2.6, r * 0.45), rot(0, r * 0.15)]], 'B*')
  const n = rot(0, -r - 3.2)
  pg.text({ x: n.x, y: n.y + 1.4 }, 'N', 3, { align: 'center', bold: true })
}

/** a scale bar of about 60 mm in round metres, alternating black and white */
function scaleBar(pg: Page, at: P, scale: number) {
  const steps = [1, 2, 5, 10, 20, 50, 100]
  const mPerMm = scale / 1000
  const unit = steps.find((s) => (s * 5) / mPerMm >= 45) ?? 100
  const seg = unit / mPerMm, n = 5, h = 2.2
  pg.pen(0.18)
  for (let i = 0; i < n; i++) {
    pg.fillColor(i % 2 ? [1, 1, 1] : [0, 0, 0]).rect(at.x + i * seg, at.y, seg, h, 'B')
    pg.text({ x: at.x + i * seg, y: at.y + h + 3.4 }, `${i * unit}`, 1.8, { align: 'center' })
  }
  pg.text({ x: at.x + n * seg, y: at.y + h + 3.4 }, `${n * unit} m`, 1.8, { align: 'center' })
}

function titleBlock(pg: Page, o: SheetOptions, title: string, scale: number, number: string, page: number, pages: number, extra: [string, string][] = []) {
  const [w, h] = PAPERS[o.paper]
  const x0 = w - MARGIN - TB, x1 = w - MARGIN, y0 = MARGIN, y1 = h - MARGIN
  const pad = 3, tw = TB - 2 * pad
  pg.pen(0.5).rect(x0, y0, TB, y1 - y0)
  let y = y0
  const rule = (weight = 0.25) => { pg.pen(weight).line({ x: x0, y }, { x: x1, y }) }
  const field = (label: string, value: string, size = 3, bold = false, lines = 2) => {
    pg.text({ x: x0 + pad, y: y + 4 }, label.toUpperCase(), 1.6, { color: [0.35, 0.35, 0.35] })
    const ls = wrap(pg, value || '—', size, tw, bold).slice(0, lines)
    ls.forEach((l, i) => pg.text({ x: x0 + pad, y: y + 5.5 + (i + 1) * size * 1.45 }, l, size, { bold }))
    y += 8 + ls.length * size * 1.45
    rule()
  }
  field('Project', o.project, 4, true, 3)
  field('Client', o.client)
  field('Location', o.location)
  for (const [k, v] of extra) field(k, v)
  field('Drawing', title, 3.6, true, 2)
  // a row of small boxes: scale, date / drawn, checked / sheet, revision
  const pair = (l1: string, v1: string, l2: string, v2: string) => {
    const mid = x0 + TB / 2
    pg.text({ x: x0 + pad, y: y + 4 }, l1.toUpperCase(), 1.6, { color: [0.35, 0.35, 0.35] })
    pg.text({ x: mid + pad, y: y + 4 }, l2.toUpperCase(), 1.6, { color: [0.35, 0.35, 0.35] })
    pg.text({ x: x0 + pad, y: y + 9.5 }, v1 || '—', 2.8, { bold: true })
    pg.text({ x: mid + pad, y: y + 9.5 }, v2 || '—', 2.8, { bold: true })
    pg.pen(0.25).line({ x: mid, y }, { x: mid, y: y + 12 })
    y += 12
    rule()
  }
  pair('Scale', scale > 0 ? `1:${scale} @ ${o.paper}` : `NTS @ ${o.paper}`, 'Date', o.date)
  pair('Drawn', o.drawnBy, 'Checked', o.checkedBy)
  pair('Sheet', number, 'Revision', o.revision)
  // notes, from the bottom up so the sheet number box stays near the corner
  const notes = [
    'All dimensions are in millimetres unless stated otherwise.',
    'Do not scale from this drawing; work to written dimensions.',
    'Check all dimensions on site before work starts and report any differences.',
    'Room areas are clear floor areas.',
  ]
  y += 2
  pg.text({ x: x0 + pad, y: y + 3 }, 'NOTES', 1.8, { bold: true })
  y += 4
  notes.forEach((n, i) => {
    const ls = wrap(pg, n, 1.8, tw - 4)
    pg.text({ x: x0 + pad, y: y + 3 }, `${i + 1}.`, 1.8)
    ls.forEach((l, k) => pg.text({ x: x0 + pad + 4, y: y + 3 + k * 2.8 }, l, 1.8))
    y += ls.length * 2.8 + 1.2
  })
  // the foot: sheet count and where it came from
  pg.pen(0.25).line({ x: x0, y: y1 - 9 }, { x: x1, y: y1 - 9 })
  pg.text({ x: x0 + pad, y: y1 - 3.5 }, `Sheet ${page} of ${pages}`, 2)
  pg.text({ x: x1 - pad, y: y1 - 3.5 }, 'Drawn with Ramani 3D', 1.6, { align: 'right', color: [0.45, 0.45, 0.45] })
}

/** draw a plan onto the page: plan metres → paper mm with origin o */
function placePlan(pg: Page, d: PlanDrawing, scale: number, origin: P) {
  const k = 1000 / scale
  const T = (p: P): P => ({ x: origin.x + (p.x - d.extent.x0) * k, y: origin.y + (p.y - d.extent.y0) * k })
  // walls: solid grey with a firm outline
  pg.fillColor([0.32, 0.32, 0.32]).pen(0.35)
  for (const poly of d.walls) pg.shapes(poly.map((ring) => ring.map(T)), 'B*')
  for (const l of d.lines) {
    pg.pen(W[l.weight], l.layer === 'dim' ? [0.15, 0.15, 0.15] : [0, 0, 0], l.dash ? [1.2, 0.8] : [])
    pg.line(T(l.a), T(l.b))
  }
  for (const a of d.arcs) {
    pg.pen(W[a.weight])
    pg.arc(T(a.c), a.r * k, a.a0, a.sweep)
  }
  for (const t of d.texts) pg.text(T(t.p), t.text, t.size, { align: t.align, bold: t.bold, rot: t.rot, color: t.layer === 'dim' ? [0.1, 0.1, 0.1] : [0, 0, 0] })
}

export interface Sheet { page: Page; title: string; scale: number; number: string }

/** a drawing with its title, ready to place */
interface Placed { d: PlanDrawing; title: string; note?: string }
interface SheetSpec { views: Placed[]; scale: number; title: string; number: string; north: boolean; nts?: boolean; cover?: boolean }

const sizeMm = (d: PlanDrawing, scale: number) => ({ w: ((d.extent.x1 - d.extent.x0) * 1000) / scale, h: ((d.extent.y1 - d.extent.y0) * 1000) / scale })

/** a view's title, underlined, with its scale (and a note) */
function viewTitle(pg: Page, cx: number, ty: number, title: string, scale: number, note?: string, size = 4.5) {
  const tw = pg.measure(title, size, true)
  pg.text({ x: cx, y: ty }, title, size, { align: 'center', bold: true })
  pg.pen(0.5).line({ x: cx - tw / 2, y: ty + 1.6 }, { x: cx + tw / 2, y: ty + 1.6 })
  pg.pen(0.18).line({ x: cx - tw / 2, y: ty + 2.4 }, { x: cx + tw / 2, y: ty + 2.4 })
  pg.text({ x: cx, y: ty + 7 }, note ? `${note.toUpperCase()}  ·  SCALE 1:${scale}` : `SCALE 1:${scale}`, 2.5, { align: 'center' })
}

/** elevations and sections, packed as many to a sheet as fit at `scale`: rows × columns */
function pack(views: ViewDrawing[], scale: number, paper: Paper): ViewDrawing[][] {
  const a = drawingArea(paper)
  const aw = a.x1 - a.x0 - 8, ah = a.y1 - a.y0 - 16
  const grids: [number, number][] = [[2, 2], [2, 1], [1, 2], [1, 1]]
  const out: ViewDrawing[][] = []
  let rest = views.slice()
  while (rest.length) {
    let used = 1
    for (const [rows, cols] of grids) {
      const n = Math.min(rows * cols, rest.length)
      if (n < 2 && rows * cols > 1) continue
      const fits = rest.slice(0, n).every((v) => { const z = sizeMm(v, scale); return z.w <= aw / cols - 6 && z.h + 18 <= ah / rows })
      if (fits) { used = n; break }
    }
    out.push(rest.slice(0, used))
    rest = rest.slice(used)
  }
  return out
}

/** the permit set's cover: site data, the rule checks, the list of drawings and signatures */
function coverSheet(pg: Page, a: { x0: number; y0: number; x1: number; y1: number }, d: ReturnType<typeof permitData>, list: [string, string, string][]) {
  const x0 = a.x0 + 6, x1 = a.x1 - 6, mid = (x0 + x1) / 2
  let y = a.y0 + 14
  pg.text({ x: x0, y }, 'APPLICATION FOR A BUILDING PERMIT', 6, { bold: true })
  y += 8
  pg.text({ x: x0, y }, [d.site.council, plotLabel(d.site)].filter(Boolean).join('  ·  ').toUpperCase(), 3.2)
  y += 10
  // site data, left
  const col = (x: number, title: string) => { pg.text({ x, y }, title, 3, { bold: true }); pg.pen(0.35).line({ x, y: y + 1.6 }, { x: x + (x1 - x0) / 2 - 8, y: y + 1.6 }) }
  col(x0, 'SITE DATA')
  col(mid, 'DRAWINGS')
  let yl = y + 7, yr = y + 7
  for (const [k, v] of d.rows) {
    pg.text({ x: x0, y: yl }, k.toUpperCase(), 1.8, { color: [0.35, 0.35, 0.35] })
    const lines = wrap(pg, v, 2.4, (x1 - x0) / 2 - 50)
    lines.forEach((l, i) => pg.text({ x: x0 + 42, y: yl + i * 3.6 }, l, 2.4))
    yl += Math.max(5.2, lines.length * 3.6 + 1.6)
  }
  for (const [n, t, sc] of list) {
    pg.text({ x: mid, y: yr }, n, 2.4, { bold: true })
    pg.text({ x: mid + 18, y: yr }, t.length > 60 ? `${t.slice(0, 58)}…` : t, 2.4)
    pg.text({ x: x1, y: yr }, sc, 2.4, { align: 'right' })
    yr += 5.2
  }
  // the rule checks
  y = Math.max(yl, yr) + 6
  pg.text({ x: x0, y }, 'COMPLIANCE WITH GN 93 AND GN 80 OF 2018 (Urban Planning Space Standards and Building Regulations)', 3, { bold: true })
  pg.pen(0.35).line({ x: x0, y: y + 1.6 }, { x: x1, y: y + 1.6 })
  y += 7
  const colW = (x1 - x0) / 2
  const fails = d.checks.filter((c) => c.status !== 'pass'), passes = d.checks.filter((c) => c.status === 'pass')
  const all = [...fails, ...passes]
  const per = Math.ceil(all.length / 2)
  all.forEach((c, i) => {
    const cx = i < per ? x0 : x0 + colW, cy = y + (i % per) * 4.6
    const mark = c.status === 'pass' ? 'OK' : c.status === 'warn' ? 'CHECK' : 'NOT MET'
    pg.text({ x: cx, y: cy }, mark, 2, { bold: true, color: c.status === 'pass' ? [0.1, 0.45, 0.2] : c.status === 'warn' ? [0.7, 0.45, 0] : [0.8, 0, 0] })
    pg.text({ x: cx + 16, y: cy }, c.title.length > 72 ? `${c.title.slice(0, 70)}…` : c.title, 2.2)
  })
  y += per * 4.6 + 8
  // signatures and the council's stamp
  const boxes = ['OWNER', `ARCHITECT${d.site.architect ? `: ${d.site.architect.toUpperCase()}` : ''}${d.site.architectReg ? ` (AQRB ${d.site.architectReg})` : ''}`, 'STRUCTURAL ENGINEER (ERB No.)', 'FOR OFFICIAL USE: APPROVED / DATE / STAMP']
  const bw = (x1 - x0 - 3 * 4) / 4, bh = Math.max(22, a.y1 - 8 - y)
  boxes.forEach((t, i) => {
    const bx = x0 + i * (bw + 4)
    pg.pen(0.3).rect(bx, y, bw, Math.min(bh, 34))
    wrap(pg, t, 1.8, bw - 4).forEach((l, k) => pg.text({ x: bx + 2, y: y + 4 + k * 2.8 }, l, 1.8, { bold: true }))
    pg.text({ x: bx + 2, y: y + Math.min(bh, 34) - 3 }, 'Signature and date', 1.6, { color: [0.45, 0.45, 0.45] })
  })
}

export function buildSheets(p: Project, o: SheetOptions): Sheet[] {
  const idx = (o.levels.length ? o.levels : p.levels.map((_, i) => i)).filter((i) => p.levels[i]?.walls.length)
  const [w, h] = PAPERS[o.paper]
  const a = drawingArea(o.paper)
  const aw = a.x1 - a.x0 - 16, ah = a.y1 - a.y0 - 34
  const specs: SheetSpec[] = []
  const no = (group: number, k: number) => `${o.numberPrefix}${group * 100 + 1 + k}`
  // a permit set opens with the cover (site data and checks), the location plan and the site plan
  if (o.permit && idx.length) {
    specs.push({ views: [], scale: 0, title: 'COVER SHEET: SITE DATA AND COMPLIANCE', number: `${o.numberPrefix}001`, north: false, cover: true })
    const loc = fitTo(() => locationPlanDrawing(p), aw, ah, 500)
    specs.push({ views: [{ d: loc.d, title: 'LOCATION PLAN', note: 'Not to scale' }], scale: loc.scale, title: 'LOCATION PLAN', number: `${o.numberPrefix}002`, north: true, nts: true })
    const site = fitTo((sc) => sitePlanDrawing(p, sc), aw, ah, o.scale === 'auto' ? 'auto' : Math.max(o.scale, 200))
    const sc = site.scale < 200 ? 200 : site.scale
    const sd = sc === site.scale ? site.d : sitePlanDrawing(p, sc)
    specs.push({ views: [{ d: sd, title: 'SITE PLAN', note: (sd as ViewDrawing).note }], scale: sc, title: 'SITE PLAN', number: `${o.numberPrefix}003`, north: true })
  }
  // floor plans
  let planScale: number | null = null
  let planNo = 0
  if (o.plans !== false) for (const li of idx) {
    let { scale, d } = fitScale(p, li, o)
    // a permit set's floor plans are at 1:100 (GN 80, Fourth Schedule) or smaller
    if (o.permit && scale < 100) ({ scale, d } = fitScale(p, li, { ...o, scale: 100 }))
    planScale ??= scale
    specs.push({ views: [{ d, title: levelTitle(p.levels[li].name || `Level ${li + 1}`) }], scale, title: levelTitle(p.levels[li].name || `Level ${li + 1}`), number: no(1, planNo++), north: true })
  }
  // the roof plan
  if (o.roofPlan !== false && p.roof.style !== 'none') {
    const fit = fitTo((s) => roofPlanDrawing(p, { scale: s }) ?? { kind: 'roof' as const, title: '', walls: [], lines: [], arcs: [], texts: [], building: { x0: 0, y0: 0, x1: 1, y1: 1 }, extent: { x0: 0, y0: 0, x1: 1, y1: 1 } }, aw, ah, o.scale === 'auto' ? planScale ?? 'auto' : o.scale)
    if (fit.d.lines.length) specs.push({ views: [{ d: fit.d, title: 'ROOF PLAN', note: (fit.d as ViewDrawing).note }], scale: fit.scale, title: 'ROOF PLAN', number: no(1, planNo++), north: true })
  }
  // elevations and sections, at the plans' scale where they fit
  const groups: { group: number; make: (s: number) => ViewDrawing[] }[] = []
  if (o.elevations !== false && idx.length) groups.push({ group: 2, make: (s) => (['down', 'right', 'up', 'left'] as const).map((side) => elevationDrawing(p, side, { scale: s, north: o.north })) })
  if (o.sections !== false && idx.length) groups.push({ group: 3, make: (s) => sectionCuts(p).map((c) => sectionDrawing(p, c, { scale: s })) })
  for (const g of groups) {
    let scale = o.scale === 'auto' ? planScale ?? 100 : o.scale
    // a permit set asks for sections at 1:50 (GN 80, Fourth Schedule), where they fit the paper
    if (o.permit && g.group === 3) { const v50 = g.make(50); if (v50.every((v) => { const z = sizeMm(v, 50); return z.w <= aw && z.h + 18 <= ah })) scale = 50 }
    let views = g.make(scale)
    // too big for the sheet even alone: the next scale down
    while (o.scale === 'auto' && views.some((v) => { const z = sizeMm(v, scale); return z.w > aw || z.h + 18 > ah }) && scale < 1000) {
      scale = AUTO.find((s) => s > scale) ?? 1000
      views = g.make(scale)
    }
    pack(views, scale, o.paper).forEach((vs, k) => {
      const title = vs.length === 1 ? vs[0].title : g.group === 2 ? 'ELEVATIONS' : 'SECTIONS'
      specs.push({ views: vs.map((d) => ({ d, title: d.title, note: d.note })), scale, title, number: `${o.numberPrefix}${g.group * 100 + 1 + k}`, north: false })
    })
  }

  const permit = o.permit ? permitData(p) : null
  const extra: [string, string][] = permit ? [['Council', permit.site.council]] : []
  const opts = permit && !o.location ? { ...o, location: plotLabel(permit.site) } : o
  return specs.map((sp, n) => {
    const pg = new Page(w, h)
    // border
    pg.pen(0.5).rect(MARGIN, MARGIN, w - 2 * MARGIN, h - 2 * MARGIN)
    pg.pen(0.25).rect(BIND, MARGIN, w - MARGIN - BIND - TB, h - 2 * MARGIN)
    if (sp.cover && permit) {
      coverSheet(pg, a, permit, specs.map((x) => [x.number, x.title, x.nts ? 'NTS' : x.scale > 0 ? `1:${x.scale}` : '—']))
      titleBlock(pg, opts, sp.title, 0, sp.number, n + 1, specs.length, extra)
      return { page: pg, title: sp.title, scale: 0, number: sp.number }
    }
    if (sp.views.length === 1) {
      // one drawing, centred in the area above its title
      const { d, title, note } = sp.views[0]
      const z = sizeMm(d, sp.scale)
      const cx = (a.x0 + a.x1) / 2, top = a.y0 + 8 + Math.max(0, (a.y1 - a.y0 - 34 - z.h) / 2)
      placePlan(pg, d, sp.scale, { x: cx - z.w / 2, y: top })
      if (sp.nts) {
        const tw = pg.measure(title, 4.5, true), ty = Math.min(top + z.h + 12, a.y1 - 14)
        pg.text({ x: cx, y: ty }, title, 4.5, { align: 'center', bold: true })
        pg.pen(0.5).line({ x: cx - tw / 2, y: ty + 1.6 }, { x: cx + tw / 2, y: ty + 1.6 })
        pg.text({ x: cx, y: ty + 7 }, 'NOT TO SCALE', 2.5, { align: 'center' })
      } else viewTitle(pg, cx, Math.min(top + z.h + 12, a.y1 - 14), title, sp.scale, note)
    } else {
      const cols = sp.views.length > 1 && sp.views.every((v) => sizeMm(v.d, sp.scale).w <= (a.x1 - a.x0 - 8) / 2 - 6) ? 2 : 1
      const rows = Math.ceil(sp.views.length / cols)
      const cw = (a.x1 - a.x0 - 8) / cols, ch = (a.y1 - a.y0 - 16) / rows
      sp.views.forEach((v, k) => {
        const r = Math.floor(k / cols), c = k % cols
        const z = sizeMm(v.d, sp.scale)
        const cx = a.x0 + 4 + cw * (c + 0.5)
        const top = a.y0 + 8 + ch * r + Math.max(0, (ch - z.h - 18) / 2)
        placePlan(pg, v.d, sp.scale, { x: cx - z.w / 2, y: top })
        viewTitle(pg, cx, top + z.h + 8, v.title, sp.scale, v.note, 3.6)
      })
    }
    if (sp.north) northArrow(pg, { x: a.x1 - 14, y: a.y0 + 16 }, o.north)
    if (!sp.nts) scaleBar(pg, { x: a.x0 + 6, y: a.y1 - 12 }, sp.scale)
    titleBlock(pg, opts, sp.title, sp.nts ? 0 : sp.scale, sp.number, n + 1, specs.length, extra)
    return { page: pg, title: sp.title, scale: sp.scale, number: sp.number }
  })
}

export function sheetsPdf(p: Project, o: SheetOptions): Uint8Array {
  const sheets = buildSheets(p, o)
  return pdfFile(sheets.map((s) => s.page), { title: `${o.project} — drawings`, author: o.drawnBy, subject: sheets.map((s) => s.title).join(', ') })
}

