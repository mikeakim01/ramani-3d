import type { RoomType } from './types'
import { CLAUDE_ENABLED } from './config'

/** Claude reading the plan, through the artifact viewer's `sample` capability. */
type SampleFn = ((input: string, opts?: Record<string, unknown>) => Promise<{ text: string }>) & {
  json: <T>(input: string, opts?: Record<string, unknown>) => Promise<T>
  limits: () => Promise<{ images?: { maxCount: number } }>
}

let samplePromise: Promise<SampleFn | null> | null = null
export function getSample(): Promise<SampleFn | null> {
  if (samplePromise) return samplePromise
  const host = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude
  if (!host?.use) return (samplePromise = Promise.resolve(null))
  samplePromise = host
    .use('sample')
    .then(async (s) => {
      if (!s) return null
      const fn = s as SampleFn
      const lim = await fn.limits().catch(() => null)
      return lim?.images ? fn : null
    })
    .catch(() => null)
  return samplePromise
}

export interface AiRead {
  rooms: { name: string; type: RoomType; x: number; y: number }[]
  dimension: { x1: number; y1: number; x2: number; y2: number; metres: number } | null
  walls: { x1: number; y1: number; x2: number; y2: number }[]
  notes: string
}

const TYPES: RoomType[] = ['living', 'bedroom', 'kitchen', 'dining', 'bath', 'office', 'corridor', 'garage', 'store', 'other']

/** Is Claude reading available here — through the claude.ai viewer, or through this site's own /api/read-plan? */
let availPromise: Promise<'sample' | 'server' | null> | null = null
export function aiMode(): Promise<'sample' | 'server' | null> {
  if (availPromise) return availPromise
  if (!CLAUDE_ENABLED) return (availPromise = Promise.resolve(null))
  availPromise = getSample().then(async (s) => {
    if (s) return 'sample' as const
    if (!/^https?:$/.test(location.protocol)) return null
    try {
      const r = await fetch('/api/health', { cache: 'no-store' })
      const j = r.ok ? await r.json() : null
      return j?.ai ? ('server' as const) : null
    } catch {
      return null
    }
  })
  return availPromise
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader()
    fr.onload = () => res(String(fr.result).split(',')[1] ?? '')
    fr.onerror = () => rej(fr.error)
    fr.readAsDataURL(b)
  })
}

async function readViaServer(image: Blob, w: number, h: number, wantWalls: boolean, signal: AbortSignal): Promise<Partial<AiRead>> {
  const data = await blobToBase64(image)
  if (data.length > 3_500_000) throw { code: 'image_rejected' }
  let r: Response
  try {
    r = await fetch('/api/read-plan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: data, mediaType: image.type || 'image/png', w, h, wantWalls }),
      signal,
    })
  } catch (e) {
    throw { code: (e as Error)?.name === 'AbortError' ? 'cancelled' : 'network' }
  }
  const j = await r.json().catch(() => null)
  if (!r.ok) throw { code: j?.error ?? 'server' }
  return j as Partial<AiRead>
}

// ---------------------------------------------------------------- full-plan reading with self-checks (server)

export interface SpecOpening { kind: 'door' | 'window'; t: number; w: number }
export interface SpecWall { x1: number; y1: number; x2: number; y2: number; openings: SpecOpening[] }
export interface PlanSpec {
  walls: SpecWall[]
  rooms: AiRead['rooms']
  dimension: AiRead['dimension']
  entrance: { wall: number; opening: number } | null
  notes: string
}

async function post(body: Record<string, unknown>, signal: AbortSignal) {
  let r: Response
  try {
    r = await fetch('/api/read-plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (e) {
    throw { code: (e as Error)?.name === 'AbortError' ? 'cancelled' : 'network' }
  }
  const j = await r.json().catch(() => null)
  if (!r.ok) throw { code: j?.error ?? 'server' }
  return j
}

export async function serverReadPlan(image: Blob, w: number, h: number, signal: AbortSignal): Promise<PlanSpec> {
  const data = await blobToBase64(image)
  if (data.length > 4_000_000) throw { code: 'too_large' }
  return normaliseSpec(await post({ mode: 'read', image: data, mediaType: image.type || 'image/png', w, h }, signal))
}

export async function serverRefinePlan(
  image: Blob, overlay: Blob, w: number, h: number, current: PlanSpec,
  metrics: { recall: number; precision: number; enclosed: number }, attempt: number, signal: AbortSignal,
): Promise<PlanSpec> {
  const [a, b] = await Promise.all([blobToBase64(image), blobToBase64(overlay)])
  if (a.length + b.length > 4_100_000) throw { code: 'too_large' }
  const r3 = (v: number) => Math.round(v * 1000) / 1000
  const compact = {
    walls: current.walls.map((q) => ({ x1: r3(q.x1), y1: r3(q.y1), x2: r3(q.x2), y2: r3(q.y2), openings: q.openings.map((o) => ({ kind: o.kind, t: r3(o.t), w: r3(o.w) })) })),
    rooms: current.rooms.map((r) => ({ name: r.name, type: r.type, x: r3(r.x), y: r3(r.y) })),
    dimension: current.dimension,
    entrance: current.entrance,
  }
  return normaliseSpec(await post({
    mode: 'refine', image: a, mediaType: image.type || 'image/png', overlay: b, overlayType: overlay.type || 'image/jpeg',
    w, h, current: JSON.stringify(compact), metrics, attempt,
  }, signal))
}

function normaliseSpec(raw: unknown): PlanSpec {
  const base = normalise(raw as Partial<AiRead>)
  const r = (raw ?? {}) as { walls?: unknown[]; entrance?: { wall?: unknown; opening?: unknown } | null }
  const n01 = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : NaN)
  const walls: SpecWall[] = (Array.isArray(r.walls) ? r.walls : []).slice(0, 400).flatMap((q) => {
    const w = (q ?? {}) as Record<string, unknown>
    const x1 = n01(w.x1), y1 = n01(w.y1), x2 = n01(w.x2), y2 = n01(w.y2)
    if ([x1, y1, x2, y2].some(isNaN) || (x1 === x2 && y1 === y2)) return []
    const openings = (Array.isArray(w.openings) ? w.openings : []).slice(0, 20).flatMap((o) => {
      const op = (o ?? {}) as Record<string, unknown>
      const t = n01(op.t), ow = n01(op.w)
      if (isNaN(t) || isNaN(ow) || ow <= 0) return []
      return [{ kind: op.kind === 'window' ? 'window' : 'door', t, w: ow } as SpecOpening]
    })
    return [{ x1, y1, x2, y2, openings }]
  })
  const e = r.entrance
  const ew = Number(e?.wall), eo = Number(e?.opening)
  const entrance = e && Number.isInteger(ew) && Number.isInteger(eo) && walls[ew]?.openings[eo]?.kind === 'door' ? { wall: ew, opening: eo } : null
  return { walls, rooms: base.rooms, dimension: base.dimension, entrance, notes: base.notes }
}

export async function readPlanWithClaude(image: Blob, w: number, h: number, wantWalls: boolean, signal: AbortSignal): Promise<AiRead> {
  const mode = await aiMode()
  if (!mode) throw { code: 'unavailable' }
  const raw = mode === 'server' ? await readViaServer(image, w, h, wantWalls, signal) : await readViaSample(image, w, h, wantWalls, signal)
  return normalise(raw)
}

async function readViaSample(image: Blob, w: number, h: number, wantWalls: boolean, signal: AbortSignal): Promise<Partial<AiRead>> {
  const sample = await getSample()
  if (!sample) throw { code: 'unavailable' }
  const prompt = `You are reading an architectural floor plan drawing (image attached; the original is ${w} × ${h} px).
Reply with ONLY one JSON object of this shape:
{"rooms":[{"name":"Bedroom 1","type":"bedroom","x":0.42,"y":0.31}],"dimension":{"x1":0.1,"y1":0.05,"x2":0.9,"y2":0.05,"metres":14.0},"walls":[{"x1":0.1,"y1":0.15,"x2":0.9,"y2":0.15}],"notes":"..."}
Rules:
- All coordinates are fractions of the image width (x) and height (y): 0 is the left/top edge, 1 the right/bottom edge.
- rooms: one entry for every labelled space, positioned at the centre of its label text. "name" as written on the plan, in Title Case. "type" is one of ${TYPES.join(', ')}.
- dimension: the longest dimension line whose value you can read clearly — the two end ticks and the value converted to metres (millimetres ÷ 1000, feet and inches → metres). null if none is readable.
- walls: ${wantWalls ? 'the centre lines of all walls as straight segments; join pieces that are interrupted by doors or windows into one segment.' : 'return an empty array.'}
- notes: one short sentence about anything you are unsure of (empty string if nothing).`
  return sample.json<Partial<AiRead>>(prompt, { images: [image], modelTier: 'default', signal })
}

function normalise(raw: Partial<AiRead>): AiRead {
  const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : NaN)
  const rooms = (Array.isArray(raw?.rooms) ? raw.rooms : [])
    .map((r) => ({ name: String(r?.name ?? '').slice(0, 40) || 'Room', type: (TYPES.includes(r?.type as RoomType) ? r.type : 'other') as RoomType, x: num(r?.x), y: num(r?.y) }))
    .filter((r) => !isNaN(r.x) && !isNaN(r.y))
  const d = raw?.dimension
  const dimension = d && [d.x1, d.y1, d.x2, d.y2].every((v) => !isNaN(num(v))) && typeof d.metres === 'number' && d.metres > 0
    ? { x1: num(d.x1), y1: num(d.y1), x2: num(d.x2), y2: num(d.y2), metres: d.metres }
    : null
  const walls = (Array.isArray(raw?.walls) ? raw.walls : [])
    .map((q) => ({ x1: num(q?.x1), y1: num(q?.y1), x2: num(q?.x2), y2: num(q?.y2) }))
    .filter((q) => [q.x1, q.y1, q.x2, q.y2].every((v) => !isNaN(v)))
  return { rooms, dimension, walls, notes: String(raw?.notes ?? '').slice(0, 240) }
}

export function aiErrorText(code: string | undefined) {
  switch (code) {
    case 'not_granted': return 'Claude wasn’t allowed to read the plan in this view.'
    case 'rate_limited': return 'Claude is busy or your usage limit was reached — try again in a minute.'
    case 'image_rejected': return 'Claude couldn’t read this image. Try a clearer or smaller file.'
    case 'invalid_json': return 'Claude’s answer couldn’t be read. Try again.'
    case 'refused': return 'Claude declined to read this image.'
    case 'session_expired': return 'Your Claude session expired — sign in again.'
    case 'cancelled': return 'Stopped.'
    case 'too_large': return 'This plan image is too large to send. Try a smaller file.'
    case 'network': return 'Couldn’t reach the server. Check your connection and try again.'
    case 'not_configured': return 'Reading with Claude isn’t set up on this site yet.'
    case 'unavailable': case 'images_unavailable': case 'sampling_disabled': case 'not_declared': return 'Reading with Claude isn’t available here.'
    default: return 'Something went wrong reading the plan. Try again.'
  }
}
