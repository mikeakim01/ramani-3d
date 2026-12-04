import { serverReadPlan, serverRefinePlan, aiErrorText, type PlanSpec } from './ai'
import { dataUrlToBlob } from './io'
import { learnPlan } from './learn'
import { readText, type TextBox } from './ocr'
import { maskBoxes, maskText, wallsTouchText } from './textmask'
import { buildingBox, dropOutsideHairlines, dropTextWalls, interpret, scaleFromText } from './labels'
import { buildMatchRef, overlayImage, scoreCandidate, type MatchRef, type MatchScore } from './match'
import { exteriorDoors, findRooms, planOfPx } from './rooms'
import { DEFAULTS, len, uid, type Project, type Wall } from './types'

/**
 * Plan → model, with self-checks.
 *
 *   0. Pixel reading: the in-browser wall finder (no network).
 *   1. Claude reads the whole plan into a structured spec.
 *   2–3. The best reading so far is drawn over the plan with what it missed;
 *        Claude looks at that and corrects it.
 * Every reading is scored against the drawing's own wall ink and the best one wins.
 */

export interface Attempt {
  key: 'pixel' | 'labels' | 'check' | 'read' | 'check2' | 'check3'
  label: string
  state: 'wait' | 'run' | 'done' | 'skip' | 'fail'
  score?: number
  note?: string
  best?: boolean
}

export interface PipelineHooks {
  stage: (text: string) => void
  attempts: (list: Attempt[]) => void
  candidate: (p: Project, score: number) => void
}

export interface PipelineResult {
  project: Project
  attempts: Attempt[]
  best: Attempt
  match: MatchScore
  scaleFrom: 'drawing' | 'claude' | 'text' | 'estimate'
  scaleNote: string
  notes: string
}

const GOOD_ENOUGH = 0.93

interface Cand { key: Attempt['key']; project: Project; spec: PlanSpec | null; match: MatchScore }

export async function runPipeline(
  src: HTMLCanvasElement | HTMLImageElement,
  base: Project,
  opt: { ai: boolean; demo: boolean; texts?: TextBox[] },
  hooks: PipelineHooks,
  signal: AbortSignal,
): Promise<PipelineResult> {
  const attempts: Attempt[] = [
    { key: 'pixel', label: 'Reading the walls', state: 'wait' },
    { key: 'labels', label: 'Reading the labels', state: 'wait' },
    { key: 'check', label: 'Checking the model against the labels', state: 'wait' },
    ...(opt.ai
      ? ([
          { key: 'read', label: 'Claude reads the plan', state: 'wait' },
          { key: 'check2', label: 'Check 2 · compare and correct', state: 'wait' },
          { key: 'check3', label: 'Check 3 · compare and correct', state: 'wait' },
        ] as Attempt[])
      : []),
  ]
  const emit = () => hooks.attempts(attempts.map((a) => ({ ...a })))
  const at = (k: Attempt['key']) => attempts.find((a) => a.key === k)!
  emit()

  // ---- 0. pixel reading + the reference the readings are scored against
  hooks.stage('Reading the drawing')
  at('pixel').state = 'run'
  emit()
  await tick()
  const ref = buildMatchRef(src)
  let learned = learnPlan(src, base)
  const ts = learned.walls.map((w) => w.t).sort((a, b) => a - b)
  const wallT = ts.length ? ts[Math.floor(ts.length / 2)] : DEFAULTS.wallT / (opt.demo ? base.scale : learned.scaleGuess)
  let project: Project = { ...base, walls: learned.walls, entrance: null }
  let scaleFrom: PipelineResult['scaleFrom'] = 'estimate'
  if (opt.demo || base.scaleNote.startsWith('From')) scaleFrom = 'drawing'
  else project = { ...project, scale: learned.scaleGuess, scaleNote: 'Estimated from wall thickness (about 20 cm walls)' }
  const cands: Cand[] = []
  const pixel: Cand = { key: 'pixel', project, spec: null, match: scoreCandidate(ref, project) }
  cands.push(pixel)
  finish(at('pixel'), pixel, `${learned.walls.length} walls`)
  hooks.candidate(project, pixel.match.score)
  emit()

  // ---- 1. labels: PDF text layer, else on-device OCR
  let readTexts: TextBox[] = []
  const lab = at('labels')
  if (opt.demo) {
    lab.state = 'skip'
    lab.note = 'The demo is already labelled'
  } else {
    hooks.stage('Reading room names and dimensions')
    lab.state = 'run'
    emit()
    try {
      let texts = opt.texts ?? []
      let source = 'the PDF text'
      if (texts.filter((t) => /[a-z]{3}/i.test(t.text)).length < 3) {
        texts = await readText(src, (pr) => { lab.note = `Reading text… ${Math.round(pr * 100)}%`; emit() })
        source = 'text recognition'
      }
      if (signal.aborted) throw { code: 'cancelled' }
      // lettering read as walls (a title in heavy type) goes; the readings tried later are cleaned the same way
      readTexts = texts
      const boxes = maskBoxes(texts, project.walls)
      if (boxes.length && wallsTouchText(project.walls, boxes)) {
        lab.note = 'Reading the walls again without the lettering'
        emit()
        await tick()
        const again = learnPlan(maskText(src, boxes), { ...base, scale: project.scale, scaleNote: project.scaleNote })
        if (again.walls.length >= 4) {
          learned = again
          project = { ...project, walls: again.walls }
          pixel.project = { ...pixel.project, walls: again.walls }
        }
      }
      const kept = dropOutsideHairlines(dropTextWalls(project.walls, texts))
      if (kept.length >= 4 && kept.length < project.walls.length) {
        project = { ...project, walls: kept }
        pixel.project = { ...pixel.project, walls: kept }
      }
      const read = interpret(texts, { inside: buildingBox(project) })
      if (read.labels.length) project = { ...project, labels: read.labels }
      const sc = scaleFromText(read, project, findRooms(planOfPx(project)), project.scale)
      if (sc) {
        project = { ...project, scale: sc.scale, scaleNote: `Read ${sc.note} — check it` }
        scaleFrom = 'text'
      }
      lab.state = read.labels.length || sc ? 'done' : 'skip'
      lab.note = read.labels.length || sc
        ? `${read.labels.length} room name${read.labels.length === 1 ? '' : 's'} · ${sc ? `scale ${sc.note}` : 'scale estimated from walls'} · via ${source}`
        : `No room names found (via ${source}) — name rooms in Edit plan`
    } catch (e) {
      lab.state = (e as { code?: string })?.code === 'cancelled' ? 'skip' : 'fail'
      lab.note = lab.state === 'skip' ? 'Stopped' : 'Couldn’t read the text — name rooms in Edit plan'
      console.error(e)
    }
    emit()
  }

  // ---- 2. check: re-score every wall reading now that the names are known
  const chk = at('check')
  hooks.stage('Checking the model against the labels')
  chk.state = 'run'
  emit()
  await tick()
  pixel.project = { ...pixel.project, labels: project.labels, scale: project.scale, scaleNote: project.scaleNote }
  pixel.match = scoreCandidate(ref, pixel.project)
  let bestPixel = pixel
  for (const v of learned.variants) {
    if (v.walls === learned.walls) continue
    const vw = readTexts.length ? dropOutsideHairlines(dropTextWalls(v.walls, readTexts)) : v.walls
    const pr: Project = { ...project, walls: vw.length >= 4 ? vw : v.walls }
    const m = scoreCandidate(ref, pr)
    if (m.score > bestPixel.match.score + 0.01) bestPixel = { key: 'pixel', project: pr, spec: null, match: m }
  }
  if (bestPixel !== pixel) {
    pixel.project = bestPixel.project
    pixel.match = bestPixel.match
  }
  at('pixel').score = pixel.match.score
  at('pixel').note = `${pixel.project.walls.length} walls · ${pixel.match.rooms} rooms closed`
  chk.state = 'done'
  chk.score = pixel.match.score
  const named = Math.round(pixel.match.enclosed * project.labels.length)
  chk.note = project.labels.length
    ? `${bestPixel !== pixel ? 'Switched to a better reading · ' : ''}${Math.round(pixel.match.enclosed * 100)}% room fit · named rooms closed: about ${named} of ${project.labels.length}`
    : `${pixel.match.rooms} closed rooms`
  hooks.candidate(pixel.project, pixel.match.score)
  emit()

  let notes = ''
  if (opt.ai) {
    const W = base.imgW, H = base.imgH
    let image: Blob | null = null
    try {
      image = await dataUrlToBlob(base.image!, 1400, 'image/jpeg')
    } catch {
      image = null
    }

    // ---- 1. Claude reads
    if (image) {
      hooks.stage('Claude is reading the plan · big plans can take a minute or two')
      at('read').state = 'run'
      emit()
      try {
        const spec = await serverReadPlan(image, W, H, signal)
        notes = spec.notes
        // names and scale apply to every reading
        if (spec.rooms.length) project = { ...project, labels: spec.rooms.map((r) => ({ id: uid('l'), name: r.name, type: r.type, p: { x: r.x * W, y: r.y * H } })) }
        const sc = scaleFromDimension(spec, W, H)
        if (sc && !opt.demo) {
          project = { ...project, scale: sc.scale, scaleNote: `Claude read a ${sc.metres.toFixed(2)} m dimension — check it` }
          scaleFrom = 'claude'
        }
        pixel.project = { ...pixel.project, labels: project.labels, scale: project.scale, scaleNote: project.scaleNote }
        pixel.match = scoreCandidate(ref, pixel.project)
        at('pixel').score = pixel.match.score
        const c = fromSpec('read', spec, project, wallT, ref)
        cands.push(c)
        finish(at('read'), c, `${c.project.walls.length} walls · ${spec.rooms.length} rooms named`)
        hooks.candidate(c.project, c.match.score)
      } catch (e) {
        fail(at('read'), e)
      }
      emit()
    } else {
      fail(at('read'), { code: 'image_rejected' })
    }

    // ---- 2–3. compare and correct
    for (const key of ['check2', 'check3'] as const) {
      const a = at(key)
      const bestNow = pick(cands)
      if (signal.aborted || !image || at('read').state === 'fail') {
        a.state = 'skip'
        a.note = signal.aborted ? 'Stopped' : 'Needs Claude’s first reading'
        emit()
        continue
      }
      if (bestNow.match.score >= GOOD_ENOUGH) {
        a.state = 'skip'
        a.note = `Not needed · already ${pct(bestNow.match.score)} match`
        emit()
        continue
      }
      hooks.stage(`${key === 'check2' ? 'Check 2' : 'Check 3'}: comparing the model with your drawing`)
      a.state = 'run'
      a.note = `Correcting the ${bestNow.key === 'pixel' ? 'pixel reading' : 'best reading'} (${pct(bestNow.match.score)})`
      emit()
      try {
        const spec = bestNow.spec ?? toSpec(bestNow.project)
        const over = await overlayImage(src, bestNow.project, ref, bestNow.match)
        const m = bestNow.match
        const fixed = await serverRefinePlan(image, over, W, H, spec, { recall: m.recall, precision: m.precision, enclosed: m.enclosed }, key === 'check2' ? 2 : 3, signal)
        const c = fromSpec(key, { ...fixed, rooms: fixed.rooms.length ? fixed.rooms : spec.rooms }, project, wallT, ref)
        cands.push(c)
        finish(a, c, `${c.project.walls.length} walls`)
        hooks.candidate(c.project, c.match.score)
      } catch (e) {
        fail(a, e)
      }
      emit()
    }
  }

  // ---- best reading wins
  const best = pick(cands)
  for (const a of attempts) a.best = a.key === best.key
  let out = best.project
  if (!out.entrance || !out.walls.some((w) => w.id === out.entrance!.wallId)) {
    const doors = exteriorDoors(planOfPx(out))
    // the main door opens into a foyer, entry or hall when the plan names one; else the widest
    // (an open-plan foyer shares its room with the living room, so go by the nearest foyer name, within 10 m)
    const entries = out.labels.filter((l) => ENTRY.test(l.name))
    const reach = 10 / (out.scale || 0.02)
    const score = (d: (typeof doors)[number]) => {
      const near = Math.min(Infinity, ...entries.map((l) => Math.hypot(l.p.x - d.c.x, l.p.y - d.c.y)))
      return (near < reach ? 1e6 * (1 - near / reach) : 0) + d.width
    }
    const d = [...doors].sort((a, b) => score(b) - score(a) || b.c.y - a.c.y)[0]
    out = { ...out, entrance: d ? { wallId: d.wallId, openingId: d.openingId } : null }
  }
  hooks.stage('Building the 3D model')
  hooks.candidate(out, best.match.score)
  emit()
  return { project: out, attempts, best: at(best.key), match: best.match, scaleFrom, scaleNote: out.scaleNote, notes }
}

// ---------------------------------------------------------------------------

const ENTRY = /\b(foyer|entry|entrance|lobby|hall|vestibule|reception|ukumbi)\b/i
const pct = (v: number) => `${Math.round(v * 100)}%`
const tick = () => new Promise((r) => setTimeout(r, 30))

function pick(c: Cand[]) {
  return c.reduce((a, b) => (b.match.score > a.match.score + 0.005 ? b : a))
}

function finish(a: Attempt, c: Cand, detail: string) {
  a.state = 'done'
  a.score = c.match.score
  a.note = `${detail} · ${c.match.rooms} rooms closed`
}

function fail(a: Attempt, e: unknown) {
  const code = (e as { code?: string })?.code
  a.state = code === 'cancelled' ? 'skip' : 'fail'
  a.note = code === 'cancelled' ? 'Stopped' : aiErrorText(code)
}

function scaleFromDimension(spec: PlanSpec, W: number, H: number) {
  const d = spec.dimension
  if (!d) return null
  const px = Math.hypot((d.x2 - d.x1) * W, (d.y2 - d.y1) * H)
  if (px < 40 || d.metres < 1 || d.metres > 400) return null
  return { scale: d.metres / px, metres: d.metres }
}

/** Claude's spec → walls in image pixels, squared up and joined. */
function fromSpec(key: Cand['key'], spec: PlanSpec, base: Project, wallT: number, ref: MatchRef): Cand {
  const W = base.imgW, H = base.imgH, m = base.scale
  const walls: Wall[] = spec.walls.map((q) => {
    let a = { x: q.x1 * W, y: q.y1 * H }, b = { x: q.x2 * W, y: q.y2 * H }
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y)
    if (dy < dx * 0.08) { const y = (a.y + b.y) / 2; a = { ...a, y }; b = { ...b, y } }
    else if (dx < dy * 0.08) { const x = (a.x + b.x) / 2; a = { ...a, x }; b = { ...b, x } }
    return { id: uid('w'), a, b, t: wallT, openings: [] }
  })
  joinEnds(walls, Math.max(4, 0.35 / m))
  walls.forEach((w, i) => {
    const L = len(w)
    const sw = spec.walls[i]
    w.openings = sw.openings.flatMap((o) => {
      const min = (o.kind === 'door' ? 0.6 : 0.4) / m
      const width = Math.min(Math.max(o.w * W, min), 3.5 / m, L * 0.9)
      const at = Math.min(Math.max(o.t * L, width / 2), L - width / 2)
      return width > 2 && L > width ? [{ id: uid('o'), kind: o.kind, at, w: width }] : []
    })
  })
  const kept = walls.filter((w) => len(w) > 2)
  let entrance: Project['entrance'] = null
  if (spec.entrance) {
    const w = walls[spec.entrance.wall]
    const o = w?.openings[spec.entrance.opening]
    if (w && o && kept.includes(w)) entrance = { wallId: w.id, openingId: o.id }
  }
  const project: Project = { ...base, walls: kept, entrance }
  const rooms = findRooms(planOfPx(project))
  return { key, project, spec, match: scoreCandidate(ref, project, rooms) }
}

/** Snap wall ends onto walls they nearly touch, so rooms close. */
function joinEnds(walls: Wall[], tol: number) {
  for (const w of walls) {
    for (const end of ['a', 'b'] as const) {
      const p = w[end]
      let best: { d: number; x: number; y: number } | null = null
      for (const o of walls) {
        if (o === w) continue
        const L = len(o)
        if (L < 1) continue
        const ux = (o.b.x - o.a.x) / L, uy = (o.b.y - o.a.y) / L
        const s = (p.x - o.a.x) * ux + (p.y - o.a.y) * uy
        if (s < -tol || s > L + tol) continue
        const cs = Math.min(L, Math.max(0, s))
        const x = o.a.x + ux * cs, y = o.a.y + uy * cs
        const d = Math.hypot(p.x - x, p.y - y)
        // don't fold a wall onto a parallel one
        const wl = len(w)
        const par = wl > 0 && Math.abs(((w.b.x - w.a.x) / wl) * uy - ((w.b.y - w.a.y) / wl) * ux) < 0.2
        if (d <= tol && !par && (!best || d < best.d)) best = { d, x, y }
      }
      if (best) w[end] = { x: best.x, y: best.y }
    }
  }
}

/** Walls in pixels → spec in fractions, so a pixel reading can be corrected by Claude. */
export function toSpec(p: Project): PlanSpec {
  const W = p.imgW, H = p.imgH
  const walls = p.walls.map((w) => {
    const L = Math.max(1, len(w))
    return {
      x1: w.a.x / W, y1: w.a.y / H, x2: w.b.x / W, y2: w.b.y / H,
      openings: w.openings.map((o) => ({ kind: o.kind, t: o.at / L, w: o.w / W })),
    }
  })
  let entrance: PlanSpec['entrance'] = null
  if (p.entrance) {
    const wi = p.walls.findIndex((w) => w.id === p.entrance!.wallId)
    const oi = wi >= 0 ? p.walls[wi].openings.findIndex((o) => o.id === p.entrance!.openingId) : -1
    if (oi >= 0) entrance = { wall: wi, opening: oi }
  }
  return {
    walls,
    rooms: p.labels.map((l) => ({ name: l.name, type: l.type, x: l.p.x / W, y: l.p.y / H })),
    dimension: null,
    entrance,
    notes: '',
  }
}
