/**
 * GET /api/health           — quick: is the server up, is Claude reading configured?
 * GET /api/health?deep=1    — also confirms the Anthropic key and model with a free metadata call
 *                             (GET /v1/models/{model}); cached for 60 s per instance.
 * Never reveals the key.
 */

const MODEL = (process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5').trim()

type KeyState = 'valid' | 'invalid' | 'missing' | 'unreachable' | 'model_unavailable'
let cache: { at: number; key: KeyState; model: string | null; latencyMs: number | null; reason: string | null } | null = null

async function checkAnthropic() {
  // trim: a key pasted with a trailing space or line break is otherwise an invalid header
  const key = (process.env.ANTHROPIC_API_KEY ?? '').trim()
  if (!key) return { key: 'missing' as KeyState, model: null, latencyMs: null, reason: null }
  if (cache && Date.now() - cache.at < 60_000) return cache
  const t0 = Date.now()
  let state: KeyState
  let model: string | null = null
  let reason: string | null = null
  try {
    const r = await fetch(`https://api.anthropic.com/v1/models/${encodeURIComponent(MODEL)}`, {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(8000),
    })
    if (r.ok) {
      const j = (await r.json().catch(() => null)) as { display_name?: string } | null
      state = 'valid'
      model = j?.display_name ?? MODEL
    } else {
      const body = (await r.json().catch(() => null)) as { error?: { type?: string; message?: string } } | null
      reason = `HTTP ${r.status}${body?.error?.type ? ` ${body.error.type}` : ''}${body?.error?.message ? `: ${body.error.message.slice(0, 160)}` : ''}`
      state = r.status === 401 || r.status === 403 ? 'invalid' : r.status === 404 ? 'model_unavailable' : 'unreachable'
      console.error('health: anthropic check', reason)
    }
  } catch (e) {
    reason = `${(e as Error)?.name ?? 'Error'}: ${String((e as Error)?.message ?? e).slice(0, 160)}`
    state = 'unreachable'
    console.error('health: anthropic check failed', reason)
  }
  cache = { at: Date.now(), key: state, model, latencyMs: Date.now() - t0, reason }
  return cache
}

export async function GET(req: Request): Promise<Response> {
  const deep = new URL(req.url).searchParams.get('deep') === '1'
  const base = {
    ok: true,
    ai: Boolean((process.env.ANTHROPIC_API_KEY ?? '').trim()),
    time: new Date().toISOString(),
    env: process.env.VERCEL_ENV ?? 'local',
    region: process.env.VERCEL_REGION ?? null,
    commit: (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7) || null,
    commitMessage: (process.env.VERCEL_GIT_COMMIT_MESSAGE ?? '').split('\n')[0].slice(0, 120) || null,
  }
  if (!deep) return Response.json(base, { headers: { 'cache-control': 'no-store' } })
  const a = await checkAnthropic()
  return Response.json(
    { ...base, anthropic: { key: a.key, model: MODEL, modelName: a.model, latencyMs: a.latencyMs, reason: a.reason } },
    { headers: { 'cache-control': 'no-store' } },
  )
}
