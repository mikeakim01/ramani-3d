/**
 * DXF export of the floor plans for CAD (AutoCAD, BricsCAD, ArchiCAD, Revit, LibreCAD).
 *
 * AutoCAD R12 ASCII DXF, the version every CAD program reads. Model space is in millimetres
 * at full size (1 unit = 1 mm), y up as CAD expects. Levels sit side by side, 5 m apart,
 * each with its title underneath. Layers follow the US National CAD Standard names that
 * most practices already use:
 *
 *   A-WALL       wall outlines (closed polylines, holes included)
 *   A-DOOR       door leaves and swings
 *   A-GLAZ       windows
 *   A-FLOR-STRS  stairs: outline, risers, walking line, UP/DN
 *   A-AREA-IDEN  room names and areas
 *   A-ANNO-DIMS  dimension lines, ticks and figures (drawn, not associative)
 *   A-ANNO-TTLB  level titles and notes
 *   A-ROOF-OTLN  the roof plan
 *   A-ELEV-OTLN  elevations
 *   A-SECT-MCUT  sections: what the cut passes through (closed polylines) and the roof cut
 *   A-SECT-BYND  sections: what is seen beyond the cut
 *
 * Text is sized for printing at 1:100 unless another scale is given (2.5 mm room names
 * become 250 mm tall in model space). Text is Windows-1252, as R12 expects.
 */
import type { Project } from '../model'
import { planDrawing, type Layer, type PlanDrawing } from './plan'
import { levelsByHeight, stairsOnPlan, underlayOf } from '../build/levels'
import { cutMarks, elevationDrawing, roofPlanDrawing, sectionCuts, sectionDrawing, type ViewDrawing } from './views'

const LAYERS: { name: string; colour: number; of: Layer | 'title' }[] = [
  { name: 'A-WALL', colour: 7, of: 'wall' },
  { name: 'A-DOOR', colour: 4, of: 'door' },
  { name: 'A-GLAZ', colour: 5, of: 'window' },
  { name: 'A-FLOR-STRS', colour: 6, of: 'stair' },
  { name: 'A-AREA-IDEN', colour: 3, of: 'room' },
  { name: 'A-ANNO-DIMS', colour: 1, of: 'dim' },
  { name: 'A-ANNO-TTLB', colour: 7, of: 'title' },
]
/** the outline layers of the other views */
const VIEW_LAYERS = [{ name: 'A-ROOF-OTLN', colour: 2 }, { name: 'A-ELEV-OTLN', colour: 7 }, { name: 'A-SECT-MCUT', colour: 7 }, { name: 'A-SECT-BYND', colour: 8 }]
const layerOf = (l: Layer | 'title') => LAYERS.find((x) => x.of === l)!.name

const n = (v: number) => (Math.abs(v) < 1e-9 ? '0.0' : (Math.round(v * 1000) / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'))

class Out {
  lines: string[] = []
  g(code: number, value: string | number) { this.lines.push(String(code).padStart(3, ' '), typeof value === 'number' ? n(value) : value) }
}

export interface DxfOptions {
  /** the print scale the text and dimension offsets are sized for */
  scale: number
  dims: boolean
  rooms: boolean
  areas: boolean
  levels: number[]
  /** the roof plan, elevations and sections too (side by side after the plans) */
  views?: boolean
  north?: number
}

export function planDxf(p: Project, o: DxfOptions): string {
  const out = new Out()
  const idx = (o.levels.length ? o.levels : p.levels.map((_, i) => i)).filter((i) => p.levels[i]?.walls.length)
  const drawings: { d: PlanDrawing; dx: number; title: string; kind?: ViewDrawing['kind'] }[] = []
  let x = 0
  const cuts = o.views ? sectionCuts(p) : []
  const ground = levelsByHeight(p).find((i) => p.levels[i].walls.length)
  for (const i of idx) {
    const lv = p.levels[i]
    const d = planDrawing(lv, underlayOf(p, lv), { scale: o.scale, dims: o.dims, rooms: o.rooms, areas: o.areas, stairs: stairsOnPlan(p, i) })
    if (i === ground && cuts.length) cutMarks(d, cuts, o.scale)
    const name = (lv.name || `Level ${i + 1}`).toUpperCase()
    drawings.push({ d, dx: x - d.extent.x0, title: /plan$/i.test(name) ? name : `${name} PLAN` })
    x += d.extent.x1 - d.extent.x0 + 5
  }
  if (o.views && idx.length) {
    const views: ViewDrawing[] = []
    const roof = roofPlanDrawing(p, { scale: o.scale })
    if (roof) views.push(roof)
    for (const side of ['down', 'right', 'up', 'left'] as const) views.push(elevationDrawing(p, side, { scale: o.scale, north: o.north ?? 0 }))
    for (const c of cuts) views.push(sectionDrawing(p, c, { scale: o.scale }))
    for (const v of views) {
      drawings.push({ d: v, dx: x - v.extent.x0, title: v.title, kind: v.kind })
      x += v.extent.x1 - v.extent.x0 + 5
    }
  }
  // plan metres (y down) → model millimetres (y up)
  const X = (v: number, dx: number) => (v + dx) * 1000, Y = (v: number) => -v * 1000
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const { d, dx } of drawings) {
    minX = Math.min(minX, X(d.extent.x0, dx)); maxX = Math.max(maxX, X(d.extent.x1, dx))
    minY = Math.min(minY, Y(d.extent.y1) - o.scale * 12); maxY = Math.max(maxY, Y(d.extent.y0))
  }
  if (!drawings.length) { minX = minY = 0; maxX = maxY = 1000 }

  // ---- header
  out.g(0, 'SECTION'); out.g(2, 'HEADER')
  out.g(9, '$ACADVER'); out.g(1, 'AC1009')
  out.g(9, '$DWGCODEPAGE'); out.g(3, 'ANSI_1252')
  out.g(9, '$INSBASE'); out.g(10, 0); out.g(20, 0); out.g(30, 0)
  out.g(9, '$EXTMIN'); out.g(10, minX); out.g(20, minY); out.g(30, 0)
  out.g(9, '$EXTMAX'); out.g(10, maxX); out.g(20, maxY); out.g(30, 0)
  out.g(9, '$LIMMIN'); out.g(10, minX); out.g(20, minY)
  out.g(9, '$LIMMAX'); out.g(10, maxX); out.g(20, maxY)
  out.g(9, '$MEASUREMENT'); out.g(70, '1')
  out.g(9, '$LUNITS'); out.g(70, '2')
  out.g(9, '$LTSCALE'); out.g(40, o.scale / 100)
  out.g(0, 'ENDSEC')

  // ---- tables: line types, layers, text style
  out.g(0, 'SECTION'); out.g(2, 'TABLES')
  out.g(0, 'TABLE'); out.g(2, 'LTYPE'); out.g(70, '2')
  out.g(0, 'LTYPE'); out.g(2, 'CONTINUOUS'); out.g(70, '0'); out.g(3, 'Solid line'); out.g(72, '65'); out.g(73, '0'); out.g(40, 0)
  out.g(0, 'LTYPE'); out.g(2, 'DASHED'); out.g(70, '0'); out.g(3, '__ __ __'); out.g(72, '65'); out.g(73, '2'); out.g(40, 190.5); out.g(49, 127); out.g(49, -63.5)
  out.g(0, 'ENDTAB')
  out.g(0, 'TABLE'); out.g(2, 'LAYER'); out.g(70, String(LAYERS.length + VIEW_LAYERS.length + 1))
  out.g(0, 'LAYER'); out.g(2, '0'); out.g(70, '0'); out.g(62, '7'); out.g(6, 'CONTINUOUS')
  for (const l of [...LAYERS, ...VIEW_LAYERS]) { out.g(0, 'LAYER'); out.g(2, l.name); out.g(70, '0'); out.g(62, String(l.colour)); out.g(6, 'CONTINUOUS') }
  out.g(0, 'ENDTAB')
  out.g(0, 'TABLE'); out.g(2, 'STYLE'); out.g(70, '1')
  out.g(0, 'STYLE'); out.g(2, 'STANDARD'); out.g(70, '0'); out.g(40, 0); out.g(41, 1); out.g(50, 0); out.g(71, '0'); out.g(42, 2.5); out.g(3, 'txt'); out.g(4, '')
  out.g(0, 'ENDTAB')
  out.g(0, 'ENDSEC')

  // ---- entities
  out.g(0, 'SECTION'); out.g(2, 'ENTITIES')
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number, dashed = false) => {
    out.g(0, 'LINE'); out.g(8, layer); if (dashed) out.g(6, 'DASHED')
    out.g(10, x1); out.g(20, y1); out.g(30, 0); out.g(11, x2); out.g(21, y2); out.g(31, 0)
  }
  const text = (layer: string, x0: number, y0: number, h: number, s: string, align: 'left' | 'center' | 'right', rotDeg = 0) => {
    out.g(0, 'TEXT'); out.g(8, layer)
    out.g(10, x0); out.g(20, y0); out.g(30, 0); out.g(40, h); out.g(1, s)
    if (rotDeg) out.g(50, rotDeg)
    if (align !== 'left') { out.g(72, align === 'center' ? '1' : '2'); out.g(11, x0); out.g(21, y0); out.g(31, 0) }
  }
  for (const { d, dx, title, kind } of drawings) {
    // outlines of the other views go on their own layers
    const outline = kind === 'roof' ? 'A-ROOF-OTLN' : kind === 'elevation' ? 'A-ELEV-OTLN' : kind === 'section' ? 'A-SECT-BYND' : null
    const lineLayer = (l: Layer) => (outline && l !== 'dim' && l !== 'room' && !(kind === 'section' && l === 'stair') ? (kind === 'section' && l === 'wall' ? 'A-SECT-BYND' : outline) : layerOf(l))
    const polyLayer = kind === 'section' || kind === 'elevation' ? 'A-SECT-MCUT' : 'A-WALL'
    for (const poly of d.walls) for (const ring of poly) {
      out.g(0, 'POLYLINE'); out.g(8, polyLayer); out.g(66, '1'); out.g(70, '1'); out.g(10, 0); out.g(20, 0); out.g(30, 0)
      // rings come closed (first point repeated): the closed flag draws the last edge
      for (const q of ring.slice(0, -1)) { out.g(0, 'VERTEX'); out.g(8, polyLayer); out.g(10, X(q.x, dx)); out.g(20, Y(q.y)); out.g(30, 0) }
      out.g(0, 'SEQEND'); out.g(8, polyLayer)
    }
    for (const l of d.lines) line(kind === 'section' && l.weight === 'thick' && l.layer === 'wall' ? 'A-SECT-MCUT' : lineLayer(l.layer), X(l.a.x, dx), Y(l.a.y), X(l.b.x, dx), Y(l.b.y), l.dash)
    for (const a of d.arcs) {
      // plan angles are y-down; in CAD (y up) an angle t becomes -t. ARC runs counter-clockwise.
      const s = -a.a0, e = -(a.a0 + a.sweep)
      const [from, to] = e > s ? [s, e] : [e, s]
      const deg = (r: number) => ((((r * 180) / Math.PI) % 360) + 360) % 360
      out.g(0, 'ARC'); out.g(8, layerOf(a.layer)); out.g(10, X(a.c.x, dx)); out.g(20, Y(a.c.y)); out.g(30, 0); out.g(40, a.r * 1000); out.g(50, deg(from)); out.g(51, deg(to))
    }
    for (const t of d.texts) {
      const h = (t.size * o.scale)
      // text() positions are baselines; rotation in CAD is counter-clockwise, ours clockwise with y down
      text(layerOf(t.layer), X(t.p.x, dx), Y(t.p.y), h, t.text, t.align, t.rot ? (-t.rot * 180) / Math.PI : 0)
    }
    const cx = X((d.extent.x0 + d.extent.x1) / 2, dx), ty = Y(d.extent.y1) - o.scale * 9
    text('A-ANNO-TTLB', cx, ty, 4.5 * o.scale, title, 'center')
    text('A-ANNO-TTLB', cx, ty - o.scale * 6, 2.5 * o.scale, `SCALE 1:${o.scale}  -  DIMENSIONS IN MILLIMETRES`, 'center')
  }
  out.g(0, 'ENDSEC')
  out.g(0, 'EOF')
  return out.lines.join('\r\n') + '\r\n'
}

const WIN: Record<string, number> = { '—': 0x97, '–': 0x96, '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85, '€': 0x80 }
/** the DXF text as Windows-1252 bytes */
export function dxfBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length)
  let i = 0
  for (const ch of s) { const c = ch.charCodeAt(0); out[i++] = WIN[ch] ?? (c < 256 ? c : 63) }
  return out.slice(0, i)
}
