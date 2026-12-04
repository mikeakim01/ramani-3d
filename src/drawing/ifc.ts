/**
 * IFC export for BIM tools (Revit, ArchiCAD, Vectorworks, BIMcollab, Solibri, BlenderBIM).
 *
 * IFC4, as a STEP text file. Each level is an IfcBuildingStorey at its elevation, holding:
 *   - IfcWall: an extruded rectangle along the wall's axis, its build-up as a material layer set
 *   - IfcOpeningElement cut into the wall (IfcRelVoidsElement), filled (IfcRelFillsElement) by
 *     an IfcDoor or IfcWindow with its width, height and operation
 *   - IfcSlab: the floor under the building's outline
 *   - IfcSpace: each named room, with its floor area as a quantity
 * Units are metres. Plan x is IFC +X and plan "up the sheet" is IFC +Y, with Z up.
 */
import polygonClipping, { type Polygon } from 'polygon-clipping'
import type { Project } from '../model'
import { findRooms, planOfLevel } from '../rooms'
import { DEFAULTS, len, styleOf, type Opening, type Wall } from '../types'
import { thicknessOf, wallType } from '../build/walltypes'
import { levelBelow, stairShape, storeyRise, underlayOf } from '../build/levels'
import { wallOutlines } from './plan'

const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'
/** an IFC GlobalId: 128 random bits in IFC's 22-character base-64 */
export function ifcGuid(rand: () => number = Math.random): string {
  let v = 0n
  for (let i = 0; i < 16; i++) v = (v << 8n) | BigInt(Math.floor(rand() * 256) & 255)
  let s = ''
  for (let i = 0; i < 22; i++) { s = CH[Number(v & 63n)] + s; v >>= 6n }
  return s
}

/** a STEP string: quotes doubled, anything outside printable ASCII as \X2\…\X0\ */
const str = (s: string) => {
  let out = ''
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (ch === "'") out += "''"
    else if (ch === '\\') out += '\\\\'
    else if (c >= 32 && c <= 126) out += ch
    else out += `\\X2\\${c.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`
  }
  return `'${out}'`
}
const num = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6
  const s = r.toString()
  return s.includes('.') || s.includes('e') ? s.replace('e', 'E') : `${s}.`
}

class Step {
  lines: string[] = []
  n = 0
  add(e: string) { this.n++; this.lines.push(`#${this.n}=${e};`); return `#${this.n}` }
}

export interface IfcOptions { project: string; site?: string; author?: string; now?: Date; rand?: () => number }

export function projectIfc(p: Project, o: IfcOptions): string {
  const s = new Step()
  const g = () => str(ifcGuid(o.rand))
  const pt = (x: number, y: number, z?: number) => s.add(z === undefined ? `IFCCARTESIANPOINT((${num(x)},${num(y)}))` : `IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`)
  const dir = (x: number, y: number, z?: number) => s.add(z === undefined ? `IFCDIRECTION((${num(x)},${num(y)}))` : `IFCDIRECTION((${num(x)},${num(y)},${num(z)}))`)
  const origin = pt(0, 0, 0)
  const zUp = dir(0, 0, 1)
  const place3 = (x: number, y: number, z: number, ref?: [number, number]) =>
    s.add(`IFCAXIS2PLACEMENT3D(${x || y || z ? pt(x, y, z) : origin},${ref ? zUp : '$'},${ref ? dir(ref[0], ref[1], 0) : '$'})`)
  const local = (rel: string | null, x = 0, y = 0, z = 0, ref?: [number, number]) => s.add(`IFCLOCALPLACEMENT(${rel ?? '$'},${place3(x, y, z, ref)})`)

  // ---- units and contexts
  const units = s.add(`IFCUNITASSIGNMENT((${[
    s.add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'),
    s.add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'),
    s.add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'),
    s.add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)'),
  ].join(',')}))`)
  const ctx = s.add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${place3(0, 0, 0)},${dir(0, 1)})`)
  const body = s.add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`)
  const project = s.add(`IFCPROJECT(${g()},$,${str(o.project)},$,$,$,$,(${ctx}),${units})`)

  // ---- spatial structure
  const sitePl = local(null)
  const site = s.add(`IFCSITE(${g()},$,${str(o.site || 'Site')},$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`)
  const bldPl = local(sitePl)
  const building = s.add(`IFCBUILDING(${g()},$,${str(o.project)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`)
  s.add(`IFCRELAGGREGATES(${g()},$,$,$,${project},(${site}))`)
  s.add(`IFCRELAGGREGATES(${g()},$,$,$,${site},(${building}))`)

  // the plan's y runs down the sheet: IFC's runs up
  const X = (x: number) => x, Y = (y: number) => -y
  const extrude = (profile: string, depth: number, at?: string) =>
    s.add(`IFCEXTRUDEDAREASOLID(${profile},${at ?? place3(0, 0, 0)},${zUp},${num(depth)})`)
  const shape = (solid: string) => s.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${s.add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`)
  const rect = (w: number, d: number, cx: number, cy: number) =>
    s.add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${s.add(`IFCAXIS2PLACEMENT2D(${pt(cx, cy)},$)`)},${num(w)},${num(d)})`)
  const curve = (ring: { x: number; y: number }[]) => {
    const r = ring.length > 1 && ring[0].x === ring[ring.length - 1].x && ring[0].y === ring[ring.length - 1].y ? ring.slice(0, -1) : ring
    const pts = r.map((q) => pt(X(q.x), Y(q.y)))
    pts.push(pts[0])
    return s.add(`IFCPOLYLINE((${pts.join(',')}))`)
  }
  const polyProfile = (ring: { x: number; y: number }[]) => s.add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${curve(ring)})`)

  // materials: one layer set per build-up used
  const layerSets = new Map<string, string>()
  const materials = new Map<string, string>()
  const mat = (name: string) => { let m = materials.get(name); if (!m) { m = s.add(`IFCMATERIAL(${str(name)},$,$)`); materials.set(name, m) } return m }
  const wallsBySet = new Map<string, { set: string; t: number; walls: string[] }>()

  const storeys: string[] = []
  p.levels.forEach((lv, li) => {
    const stPl = local(bldPl, 0, 0, lv.elevation)
    const storey = s.add(`IFCBUILDINGSTOREY(${g()},$,${str(lv.name || 'Level')},$,$,${stPl},$,$,.ELEMENT.,${num(lv.elevation)})`)
    storeys.push(storey)
    const elements: string[] = []
    const H = lv.wallHeight
    for (const w of lv.walls) {
      const L = len(w)
      if (L < 0.01) continue
      const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
      const wPl = local(stPl, X(w.a.x), Y(w.a.y), 0, [ux, -uy])
      const wt = wallType(w)
      const wall = s.add(`IFCWALL(${g()},$,${str(wt.short)},${str(wt.name)},$,${wPl},${shape(extrude(rect(L, w.t, L / 2, 0), H))},$,.STANDARD.)`)
      elements.push(wall)
      // build-up as a layer set (thickness as drawn: the layers are scaled to match)
      const key = `${wt.id}|${w.t.toFixed(3)}`
      let ls = layerSets.get(key)
      if (!ls) {
        const k = w.t / thicknessOf(wt)
        ls = s.add(`IFCMATERIALLAYERSET((${wt.layers.map((l) => s.add(`IFCMATERIALLAYER(${mat(l.name)},${num(l.t * k)},$,$,$,$,$)`)).join(',')}),${str(wt.name)},$)`)
        layerSets.set(key, ls)
      }
      const usage = wallsBySet.get(key) ?? { set: ls, t: w.t, walls: [] }
      usage.walls.push(wall)
      wallsBySet.set(key, usage)
      for (const op of w.openings) elements.push(...opening(w, op, wall, wPl, H))
    }
    // floor slab under the building's outline, open where a stair comes up from below
    const outline = wallOutlines(lv.walls, { solid: true }).map((poly) => poly[0]).sort((a, b) => area(b) - area(a))[0]
    if (outline) {
      const t = lv.slab ?? 0.15
      const bi = levelBelow(p, li)
      const voids = bi === undefined ? [] : (p.levels[bi].stairs ?? []).map((st) => stairShape(st, storeyRise(p, bi)).outline)
      const prof = voids.length
        ? s.add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${curve(outline)},(${voids.map(curve).join(',')}))`)
        : polyProfile(outline)
      elements.push(s.add(`IFCSLAB(${g()},$,'Floor slab',$,$,${local(stPl)},${shape(extrude(prof, t, place3(0, 0, -t)))},$,.FLOOR.)`))
    }
    // stairs: each step a block from the floor up to its tread
    for (const st of lv.stairs ?? []) {
      const sh = stairShape(st, storeyRise(p, li))
      const solids = sh.steps.map((q) => extrude(polyProfile(q.corners), q.top))
      const rep = s.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${s.add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solids.join(',')}))`)}))`)
      const name = `${sh.risers} risers x ${Math.round(sh.riser * 1000)} mm, going ${Math.round(sh.going * 1000)} mm`
      elements.push(s.add(`IFCSTAIR(${g()},$,'Stair',${str(name)},$,${local(stPl)},${rep},$,${st.kind === 'u' ? '.HALF_TURN_STAIR.' : '.STRAIGHT_RUN_STAIR.'})`))
    }
    s.add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g()},$,$,$,(${elements.join(',')}),${storey})`)
    // rooms as spaces
    const rooms = findRooms(planOfLevel(lv, underlayOf(p, lv))).filter((r) => r.labelId)
    const spaces: string[] = []
    for (const r of rooms) {
      const polys: Polygon[] = r.rects.map((q) => [[[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h], [q.x, q.y]]])
      if (!polys.length) continue
      const u = polygonClipping.union(polys[0], ...polys.slice(1))
      const ring = u.map((pp) => pp[0]).sort((a, b) => ringArea(b) - ringArea(a))[0].map(([x, y]) => ({ x, y }))
      const sp = s.add(`IFCSPACE(${g()},$,${str(r.name)},$,$,${local(stPl)},${shape(extrude(polyProfile(ring), H))},${str(r.name)},.ELEMENT.,.INTERNAL.,$)`)
      spaces.push(sp)
      const q = s.add(`IFCELEMENTQUANTITY(${g()},$,'Qto_SpaceBaseQuantities',$,$,(${s.add(`IFCQUANTITYAREA('NetFloorArea',$,$,${num(r.area)},$)`)}))`)
      s.add(`IFCRELDEFINESBYPROPERTIES(${g()},$,$,$,(${sp}),${q})`)
    }
    if (spaces.length) s.add(`IFCRELAGGREGATES(${g()},$,$,$,${storey},(${spaces.join(',')}))`)
  })
  if (storeys.length) s.add(`IFCRELAGGREGATES(${g()},$,$,$,${building},(${storeys.join(',')}))`)
  for (const u of wallsBySet.values()) {
    const usage = s.add(`IFCMATERIALLAYERSETUSAGE(${u.set},.AXIS2.,.POSITIVE.,${num(-u.t / 2)},$)`)
    s.add(`IFCRELASSOCIATESMATERIAL(${g()},$,$,$,(${u.walls.join(',')}),${usage})`)
  }

  /** an opening cut into the wall, and the door or window that fills it */
  function opening(w: Wall, op: Opening, wall: string, wPl: string, H: number): string[] {
    const head = Math.min(H - 0.05, op.head ?? DEFAULTS.head)
    const sill = op.kind === 'door' ? 0 : Math.max(0, Math.min(head - 0.3, op.sill ?? DEFAULTS.sill))
    const h = head - sill, s0 = op.at - op.w / 2
    const oPl = local(wPl, s0, 0, sill)
    const cut = s.add(`IFCOPENINGELEMENT(${g()},$,'Opening',$,$,${oPl},${shape(extrude(rect(op.w, w.t + 0.1, op.w / 2, 0), h))},$,.OPENING.)`)
    s.add(`IFCRELVOIDSELEMENT(${g()},$,$,$,${wall},${cut})`)
    const fPl = local(oPl)
    const panel = shape(extrude(rect(op.w, Math.min(0.05, w.t), op.w / 2, 0), h))
    const st = styleOf(op)
    let fill: string
    if (op.kind === 'door') {
      const operation = st === 'double' ? '.DOUBLE_DOOR_SINGLE_SWING.' : st === 'sliding' ? '.SLIDING_TO_LEFT.' : st === 'opening' ? '.NOTDEFINED.' : op.hinge === 'b' ? '.SINGLE_SWING_RIGHT.' : '.SINGLE_SWING_LEFT.'
      fill = s.add(`IFCDOOR(${g()},$,${str(`Door ${Math.round(op.w * 1000)}`)},$,$,${fPl},${panel},$,${num(h)},${num(op.w)},.DOOR.,${operation},$)`)
    } else {
      const part = st === 'sliding' ? '.DOUBLE_PANEL_VERTICAL.' : st === 'louvre' ? '.NOTDEFINED.' : '.SINGLE_PANEL.'
      fill = s.add(`IFCWINDOW(${g()},$,${str(`Window ${Math.round(op.w * 1000)} x ${Math.round(h * 1000)}`)},$,$,${fPl},${panel},$,${num(h)},${num(op.w)},.WINDOW.,${part},$)`)
    }
    s.add(`IFCRELFILLSELEMENT(${g()},$,$,$,${cut},${fill})`)
    return [fill]
  }

  const now = (o.now ?? new Date()).toISOString().slice(0, 19)
  const head = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    `FILE_NAME(${str(o.project + '.ifc')},'${now}',(${str(o.author ?? '')}),('Ramani 3D'),'Ramani 3D','Ramani 3D','');`,
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
  ]
  return [...head, ...s.lines, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n')
}

const area = (ring: { x: number; y: number }[]) => Math.abs(ring.reduce((a, q, i) => { const r = ring[(i + 1) % ring.length]; return a + q.x * r.y - r.x * q.y }, 0)) / 2
const ringArea = (ring: [number, number][]) => Math.abs(ring.reduce((a, q, i) => { const r = ring[(i + 1) % ring.length]; return a + q[0] * r[1] - r[0] * q[1] }, 0)) / 2
