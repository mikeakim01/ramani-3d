/**
 * POST /api/read-plan — sends one floor-plan image to Claude and returns what it reads.
 * The Anthropic API key stays on the server (ANTHROPIC_API_KEY); the browser never sees it.
 *
 * Body: { image: base64 (no data: prefix), mediaType, w, h, wantWalls }
 * Reply: { rooms, dimension, walls, notes } — normalised again on the client.
 */

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5'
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

function prompt(w: number, h: number, wantWalls: boolean) {
  return `You are reading an architectural floor plan drawing (image attached; the original is ${w} × ${h} px).
Reply with ONLY one JSON object of this shape:
{"rooms":[{"name":"Bedroom 1","type":"bedroom","x":0.42,"y":0.31}],"dimension":{"x1":0.1,"y1":0.05,"x2":0.9,"y2":0.05,"metres":14.0},"walls":[{"x1":0.1,"y1":0.15,"x2":0.9,"y2":0.15}],"notes":"..."}
Rules:
- All coordinates are fractions of the image width (x) and height (y): 0 is the left/top edge, 1 the right/bottom edge.
- rooms: one entry for every labelled space, positioned at the centre of its label text. "name" as written on the plan, in Title Case. "type" is one of ${TYPES.join(', ')}.
- dimension: the longest dimension line whose value you can read clearly — the two end ticks and the value converted to metres (millimetres ÷ 1000, feet and inches → metres). null if none is readable.
- walls: ${wantWalls ? 'the centre lines of all walls as straight segments; join pieces that are interrupted by doors or windows into one segment.' : 'return an empty array.'}
- notes: one short sentence about anything you are unsure of (empty string if nothing).`
}

export async function POST(req: Request): Promise<Response> {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) return fail('not_configured', 503)
  if (!sameOrigin(req)) return fail('forbidden', 403)

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
  if (limited(ip)) return fail('rate_limited', 429)

  const len = Number(req.headers.get('content-length') || 0)
  if (len > MAX_BODY) return fail('too_large', 413)
  let body: { image?: unknown; mediaType?: unknown; w?: unknown; h?: unknown; wantWalls?: unknown }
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
  if (!image || !mediaType || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200)) || !(w > 0 && w < 20000 && h > 0 && h < 20000)) {
    return fail('bad_request', 400)
  }

  let r: Response
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4096,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: prompt(w, h, body.wantWalls === true) },
          ],
        }],
      }),
      signal: AbortSignal.timeout(55_000),
    })
  } catch (e) {
    console.error('read-plan: upstream fetch failed', (e as Error)?.name)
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
