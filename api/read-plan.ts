/**
 * POST /api/read-plan — sends one floor-plan image to Claude and returns what it reads.
 * The Anthropic API key stays on the server (ANTHROPIC_API_KEY); the browser never sees it.
 *
 * Two modes:
 *   read   — Body { mode:'read', image, mediaType, w, h }
 *            Claude reads the whole plan: walls with their doors and windows, rooms, a dimension, the entrance.
 *   refine — Body { mode:'refine', image, mediaType, w, h, overlay, overlayType, current, metrics, attempt }
 *            Claude sees its earlier reading drawn over the plan, with what was missed, and corrects it.
 * Reply: { walls, rooms, dimension, entrance, notes } in fractions of the image — normalised on the client.
 */

const MODEL = (process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5').trim()
const MAX_BODY = 4_400_000 // Vercel's request limit is 4.5 MB
const MEDIA = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const TYPES = ['living', 'bedroom', 'kitchen', 'dining', 'bath', 'office', 'corridor', 'garage', 'store', 'other']

// Best-effort per-instance rate limit. For a hard limit add a Vercel Firewall rate-limit rule on /api/read-plan.
const WINDOW_MS = 10 * 60 * 1000
const LIMIT = Number(process.env.RATE_LIMIT_PER_10MIN || 12)
const hits = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS)
  list.push(now)
  hits.set(ip, list)
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > WINDOW_MS) hits.delete(k)
  return list.length > LIMIT
}

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } })
}

function sameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (!origin) return false
  let host: string
  try {
    host = new URL(origin).host
  } catch {
    return false
  }
  const self = req.headers.get('x-forwarded-host') || req.headers.get('host')
  if (host === self) return true
  const extra = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
  return extra.includes(origin)
}

const SHAPE = `{"walls":[{"x1":0.10,"y1":0.15,"x2":0.90,"y2":0.15,"openings":[{"kind":"door","t":0.30,"w":0.035},{"kind":"window","t":0.70,"w":0.05}]}],"rooms":[{"name":"Bedroom 1","type":"bedroom","x":0.42,"y":0.31}],"dimension":{"x1":0.10,"y1":0.05,"x2":0.90,"y2":0.05,"metres":14.0},"entrance":{"wall":0,"opening":0},"notes":"..."}`

const RULES = `Rules:
- Coordinates are fractions of the image: x of the width, y of the height; 0 is the left/top edge, 1 the right/bottom edge.
- walls: the centre line of every wall, as straight segments. Run one segment along the whole length of a straight wall and put its doors and windows on it as openings; start a new segment only where the wall turns or ends. Walls meet: make end points touch the wall they run into, so that every room is closed. Keep horizontal walls exactly horizontal and vertical walls exactly vertical. Ignore furniture, fixtures, dimension lines, text, hatching, grid lines and the drawing border.
- openings: every door and window in that wall. "t" is where the centre of the opening lies along the segment (0 at x1,y1 and 1 at x2,y2). "w" is the opening width as a fraction of the image width. A door usually shows a swing arc or a gap; a window usually shows thin parallel lines across the wall.
- rooms: one entry for every labelled space, at the centre of its label. "name" as written, in Title Case. "type" is one of ${TYPES.join(', ')}.
- dimension: the longest dimension line whose value you can read clearly: its two end ticks and the value in metres (mm ÷ 1000; feet and inches converted). null if none is readable.
- entrance: the main front door, as the index of its wall in "walls" and of the opening in that wall's "openings". null if unclear.
- notes: one short sentence about anything you are unsure of, or "".`

function readPrompt(w: number, h: number) {
  return `You are reading an architectural floor plan drawing (image attached; ${w} × ${h} px) so that it can be built as a 3D model.
Reply with ONLY one JSON object of this shape:
${SHAPE}
${RULES}`
}

function refinePrompt(w: number, h: number, current: string, metrics: { recall: number; precision: number; enclosed: number }, attempt: number) {
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return `You are checking a reading of an architectural floor plan (${w} × ${h} px) before it is built as a 3D model. This is check ${attempt} of 3.
Image 1 is the original plan. Image 2 is the current reading drawn over a faded copy of the plan:
- red lines: walls, each with its index in a red tag
- blue: doors, cyan: windows
- YELLOW: wall ink in the drawing that no wall covers (missing or misplaced walls)
- MAGENTA: walls in the reading with no wall under them in the drawing (wrong or misplaced walls)
Measured match: ${pct(metrics.recall)} of the drawing's wall ink covered, ${pct(metrics.precision)} of the reading's walls on ink, ${pct(metrics.enclosed)} room score (named rooms closed, with one closed room per name).
Yellow can include stains, furniture or scribbles drawn with a thick pen: only add a wall where the drawing really shows a wall.

The current reading:
${current}

Fix it: add walls where there is yellow, move or remove walls where there is magenta, close every room, and add, move or remove doors and windows so they match the drawing. Keep what is already right.
Reply with ONLY the complete corrected JSON object, in the same shape:
${SHAPE}
${RULES}`
}

export async function POST(req: Request): Promise<Response> {
  const key = (process.env.ANTHROPIC_API_KEY ?? '').trim()
  if (!key) return fail('not_configured', 503)
  if (!sameOrigin(req)) return fail('forbidden', 403)

  const len = Number(req.headers.get('content-length') || 0)
  if (len > MAX_BODY) return fail('too_large', 413)
  let body: {
    mode?: unknown; image?: unknown; mediaType?: unknown; w?: unknown; h?: unknown
    overlay?: unknown; overlayType?: unknown; current?: unknown; metrics?: unknown; attempt?: unknown
  }
  try {
    const text = await req.text()
    if (text.length > MAX_BODY) return fail('too_large', 413)
    body = JSON.parse(text)
  } catch {
    return fail('bad_request', 400)
  }
  const image = typeof body.image === 'string' ? body.image : ''
  const mediaType = typeof body.mediaType === 'string' && MEDIA.has(body.mediaType) ? body.mediaType : ''
  const w = Math.round(Number(body.w)), h = Math.round(Number(body.h))
  const b64 = (v: string) => /^[A-Za-z0-9+/=]+$/.test(v.slice(0, 200))
  if (!image || !mediaType || !b64(image) || !(w > 0 && w < 20000 && h > 0 && h < 20000)) {
    return fail('bad_request', 400)
  }
  const mode = body.mode === 'refine' ? 'refine' : 'read'
  const content: unknown[] = [{ type: 'image', source: { type: 'base64', media_type: mediaType, data: image } }]
  if (mode === 'refine') {
    const overlay = typeof body.overlay === 'string' ? body.overlay : ''
    const overlayType = typeof body.overlayType === 'string' && MEDIA.has(body.overlayType) ? body.overlayType : ''
    const current = typeof body.current === 'string' ? body.current : ''
    const m = (body.metrics ?? {}) as Record<string, unknown>
    const metrics = { recall: Number(m.recall) || 0, precision: Number(m.precision) || 0, enclosed: Number(m.enclosed) || 0 }
    const attempt = Math.min(3, Math.max(2, Math.round(Number(body.attempt)) || 2))
    if (!overlay || !overlayType || !b64(overlay) || !current || current.length > 80_000) return fail('bad_request', 400)
    content.push({ type: 'image', source: { type: 'base64', media_type: overlayType, data: overlay } })
    content.push({ type: 'text', text: refinePrompt(w, h, current, metrics, attempt) })
  } else {
    content.push({ type: 'text', text: readPrompt(w, h) })
  }

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
  if (limited(ip)) return fail('rate_limited', 429)

  let r: Response
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 12000,
        messages: [{ role: 'user', content }],
      }),
      signal: AbortSignal.timeout(110_000),
    })
  } catch (e) {
    console.error('read-plan: upstream fetch failed', (e as Error)?.name, String((e as Error)?.message ?? '').slice(0, 160))
    return fail('server', 504)
  }

  if (!r.ok) {
    const detail = await r.text().catch(() => '')
    console.error('read-plan: anthropic', r.status, detail.slice(0, 300))
    if (r.status === 401 || r.status === 403) return fail('not_configured', 503)
    if (r.status === 429 || r.status === 529) return fail('rate_limited', 429)
    if (r.status === 400 || r.status === 413) return fail('image_rejected', 422)
    return fail('server', 502)
  }

  const msg = (await r.json().catch(() => null)) as { content?: { type: string; text?: string }[]; stop_reason?: string } | null
  if (msg?.stop_reason === 'refusal') return fail('refused', 422)
  const text = (msg?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('')
  const a = text.indexOf('{'), b = text.lastIndexOf('}')
  if (a < 0 || b <= a) return fail('invalid_json', 502)
  try {
    const out = JSON.parse(text.slice(a, b + 1))
    return Response.json(out, { headers: { 'cache-control': 'no-store' } })
  } catch {
    return fail('invalid_json', 502)
  }
}
