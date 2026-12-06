/**
 * The canonical project model (file format v3). Everything is in METRES, on a plan whose
 * origin is the top-left corner of the uploaded drawing (x to the right, y down the page).
 *
 * Plan reading (detect, learn, labels, match, pipeline) still works in the drawing's own
 * pixels — a `PlanPx` — and is converted once with `levelFromPx`. The same conversion
 * migrates v2 project files, which stored pixels.
 */
import type { RoofStyle } from './roof'
import type { Opening, Project as PlanPx, Pt, RoomLabel, Wall } from './types'
import { uid } from './types'
import { wallBounds } from './geometry'
import type { SheetOptions } from './drawing/sheet'
import type { Stair } from './build/levels'
import type { BoqSettings } from './boq/boq'
import type { Site } from './rules/rules'
import { normaliseEnv, type Environment } from './env/model'
import type { FinishId } from './finish'
import type { Palette } from './palette'

export type { PlanPx }

/** The uploaded drawing, placed under the plan: pixel (px, py) sits at (px·mPerPx, py·mPerPx) m. */
export interface Underlay {
  image: string | null
  w: number
  h: number
  /** metres per drawing pixel — the plan's scale */
  mPerPx: number
  /** how the scale was found, shown to the user */
  note: string
  /** where the drawing's top-left corner sits on the plan, m (a floor's own drawing, lined up with the floor below) */
  ox?: number
  oy?: number
}

/** A placed object (furniture, fittings). Phase 1 fills these in; v3 files already carry the list. */
export interface SceneObject {
  id: string
  kind: string
  name: string
  /** plan position of the object's centre, m */
  x: number
  y: number
  /** rotation about the vertical, radians */
  rot: number
  /** footprint and height, m */
  w: number
  d: number
  h: number
  elevation?: number
  material?: string
  locked?: boolean
  hidden?: boolean
}

/** a dimension the user placed: from a to b, its line pushed out by `off` (m, to the left of a→b) */
export interface DimLine { id: string; a: Pt; b: Pt; off: number }

export interface Level {
  id: string
  name: string
  /** floor level above ground, m */
  elevation: number
  /** default wall height, m */
  wallHeight: number
  /** floor slab thickness, m (default 0.15) */
  slab?: number
  walls: Wall[]
  labels: RoomLabel[]
  objects: SceneObject[]
  /** dimensions placed with the Dimension tool */
  dims?: DimLine[]
  /** stairs starting on this level, climbing to the next */
  stairs?: Stair[]
  /** this floor's own drawing (an upper floor read from its own plan); else the project's */
  underlay?: Underlay
  /** openings in this floor's slab over a double-height space below, guarded by a railing */
  voids?: Void[]
}

/** a double-height opening in a floor: a rectangle on plan, m, with a railing on its open sides */
export interface Void { id: string; x: number; y: number; w: number; h: number; rail?: Railing }
export type Railing = 'steel' | 'glass' | 'none'

export interface Project {
  version: 3
  name: string
  /** display units; the model is always in metres */
  units: 'metric' | 'imperial'
  underlay: Underlay
  levels: Level[]
  /** index of the level being edited */
  active: number
  /** roof style; pitch in degrees and eaves overhang in m (unset: the usual 25° / 8° shed, 450 mm) */
  roof: { style: RoofStyle; pitch?: number; overhang?: number }
  /** main entrance door (on the active level) */
  entrance: { wallId: string; openingId: string } | null
  /**
   * Surroundings: terrain, plants, people, neighbours (see env/model.ts). Kept apart from
   * the levels so it can never change the building. Absent until first opened.
   */
  environment?: Environment
  /** title block details and choices for drawing sheets, remembered between exports */
  sheet?: Partial<Omit<SheetOptions, 'levels' | 'date' | 'project'>>
  /** the bill of quantities: the project's own prices, rates and settings */
  boq?: BoqSettings
  /** the plot and its details, for the rule checks and the permit drawings */
  site?: Partial<Site>
  /** the interior finish of the whole house (finish.ts); rooms can differ. Unset: the classic look */
  finish?: FinishId
  /** outside colours and finishing materials, roof covering, frames, floors (palette.ts). Unset: as the finish has them */
  palette?: Palette
}

export const FILE_APP = 'ramani3d'
export const FILE_VERSION = 3

export const level = (p: Project): Level => p.levels[p.active] ?? p.levels[0]

export function emptyLevel(name = 'Ground floor'): Level {
  return { id: uid('lv'), name, elevation: 0, wallHeight: 2.8, walls: [], labels: [], objects: [] }
}

export function emptyProject(name = 'Untitled plan'): Project {
  return {
    version: 3,
    name,
    units: 'metric',
    underlay: { image: null, w: 0, h: 0, mPerPx: 0.02, note: 'Not set yet' },
    levels: [emptyLevel()],
    active: 0,
    roof: { style: 'none' },
    entrance: null,
  }
}

// ------------------------------------------------------------------ pixels → metres

const scalePt = (p: { x: number; y: number }, k: number) => ({ x: p.x * k, y: p.y * k })

export function wallsToMetres(walls: Wall[], k: number): Wall[] {
  return walls.map((w) => ({
    ...w,
    a: scalePt(w.a, k),
    b: scalePt(w.b, k),
    t: w.t * k,
    openings: w.openings.map((o): Opening => ({ ...o, at: o.at * k, w: o.w * k })),
  }))
}

export function labelsToMetres(labels: RoomLabel[], k: number): RoomLabel[] {
  return labels.map((l) => ({ ...l, p: scalePt(l.p, k) }))
}

/** A pixel plan (from plan reading, or a v2 file) as a v3 project. Ids are kept. */
export function fromPx(px: PlanPx): Project {
  const k = px.scale
  return {
    version: 3,
    name: px.name,
    units: 'metric',
    underlay: { image: px.image, w: px.imgW, h: px.imgH, mPerPx: k, note: px.scaleNote },
    levels: [{ ...emptyLevel(), wallHeight: px.wallHeight || 2.8, walls: wallsToMetres(px.walls, k), labels: labelsToMetres(px.labels, k) }],
    active: 0,
    roof: { style: 'none' },
    entrance: px.entrance ? { ...px.entrance } : null,
  }
}

/** The active level back in drawing pixels, for plan-reading code that works on the drawing. */
export function toPx(p: Project): PlanPx {
  const k = 1 / p.underlay.mPerPx
  const lv = level(p)
  return {
    name: p.name,
    image: p.underlay.image,
    imgW: p.underlay.w,
    imgH: p.underlay.h,
    scale: p.underlay.mPerPx,
    scaleNote: p.underlay.note,
    walls: wallsToMetres(lv.walls, k),
    labels: labelsToMetres(lv.labels, k),
    wallHeight: lv.wallHeight,
    entrance: p.entrance ? { ...p.entrance } : null,
  }
}

/**
 * Change the plan's scale. The walls were drawn on the drawing, so they stretch with it:
 * every plan length (walls, openings, labels, objects) is multiplied by newM / oldM.
 * Heights (wall height, sills, heads) are real-world and stay as they are.
 */
export function rescale(p: Project, mPerPx: number, note: string) {
  const k = mPerPx / p.underlay.mPerPx
  if (!(k > 0) || !isFinite(k)) return
  for (const lv of p.levels) {
    lv.walls = wallsToMetres(lv.walls, k)
    lv.labels = labelsToMetres(lv.labels, k)
    lv.objects = lv.objects.map((o) => ({ ...o, x: o.x * k, y: o.y * k }))
  }
  // the surroundings keep their real sizes; only where they stand moves with the plan
  const e = p.environment
  if (e) {
    const sp = <T extends { x: number; y: number }>(q: T): T => ({ ...q, x: q.x * k, y: q.y * k })
    e.objects = e.objects.map(sp)
    e.zones = e.zones.map(sp)
    e.lines = e.lines.map((l) => ({ ...l, points: l.points.map(sp) }))
    const P = e.settings.plot
    e.settings = { ...e.settings, plot: { x0: P.x0 * k, y0: P.y0 * k, x1: P.x1 * k, y1: P.y1 * k } }
    // terrain: same grid and heights, recentred
    e.terrain = { ...e.terrain, cx: e.terrain.cx * k, cy: e.terrain.cy * k }
  }
  p.underlay = { ...p.underlay, mPerPx, note }
}

// ------------------------------------------------------------------ files

export interface ProjectFile { app: typeof FILE_APP; v: number; project: unknown }

export const toFile = (p: Project) => ({ app: FILE_APP, v: FILE_VERSION, project: p })

/**
 * Read a saved project (v2 or v3) into a v3 project, or throw.
 * v2 stored pixels with a scale; it is converted once (see `fromPx`).
 */
export function readProject(data: unknown): Project {
  const d = data as Partial<ProjectFile> | null
  if (!d || typeof d !== 'object' || !d.project) throw new Error('not a Ramani 3D project')
  const raw = d.project as Record<string, unknown>
  if (d.v === 3 || raw.version === 3) return normalise(raw as unknown as Project)
  // v2 (and earlier files without a version): pixels + scale
  const px = raw as unknown as PlanPx
  if (!Array.isArray(px.walls) || typeof px.scale !== 'number' || !(px.scale > 0)) throw new Error('not a Ramani 3D project')
  return fromPx({
    name: typeof px.name === 'string' ? px.name : 'Plan',
    image: typeof px.image === 'string' ? px.image : null,
    imgW: Number(px.imgW) || 0,
    imgH: Number(px.imgH) || 0,
    scale: px.scale,
    scaleNote: typeof px.scaleNote === 'string' ? px.scaleNote : '',
    walls: px.walls,
    labels: Array.isArray(px.labels) ? px.labels : [],
    wallHeight: Number(px.wallHeight) || 2.8,
    entrance: px.entrance ?? null,
  })
}

/** Fill in anything a v3 file may lack (files from older v3 builds, hand-edited files). */
function normalise(p: Project): Project {
  const base = emptyProject(p.name || 'Plan')
  const levels = Array.isArray(p.levels) && p.levels.length ? p.levels : base.levels
  const out: Project = {
    ...base,
    ...p,
    version: 3,
    underlay: { ...base.underlay, ...p.underlay },
    levels: levels.map((lv) => ({ ...emptyLevel(), ...lv, walls: lv.walls ?? [], labels: lv.labels ?? [], objects: lv.objects ?? [] })),
    active: Math.min(Math.max(0, p.active | 0), levels.length - 1),
    roof: { ...base.roof, ...p.roof },
  }
  const env = normaliseEnv(p.environment, wallBounds(out.levels[out.active].walls))
  if (env) out.environment = env
  else delete out.environment
  return out
}
