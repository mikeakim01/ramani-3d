import './style.css'
import { CLAUDE_ENABLED } from './config'

/** Live status page: server checks through /api, browser checks done here. */

type State = 'ok' | 'warn' | 'fail' | 'run'
interface Check { name: string; state: State; detail: string; ms?: number }

const $ = (id: string) => document.getElementById(id)!

function row(c: Check) {
  const li = document.createElement('li')
  li.dataset.state = c.state
  const dot = document.createElement('span')
  dot.className = 'st-dot'
  const t = document.createElement('div')
  const b = document.createElement('b')
  b.textContent = c.name
  const s = document.createElement('small')
  s.textContent = c.detail
  t.append(b, s)
  const pill = document.createElement('span')
  pill.className = 'st-pill'
  pill.textContent = c.state === 'ok' ? 'OK' : c.state === 'warn' ? 'Limited' : c.state === 'fail' ? 'Down' : '…'
  const ms = document.createElement('span')
  ms.className = 'st-ms'
  ms.textContent = c.ms != null ? `${c.ms} ms` : ''
  li.append(dot, t, ms, pill)
  return li
}

async function timed<T>(fn: () => Promise<T>) {
  const t0 = performance.now()
  const v = await fn()
  return { v, ms: Math.round(performance.now() - t0) }
}

interface Health {
  ok: boolean
  ai: boolean
  time: string
  env: string
  region: string | null
  commit: string | null
  commitMessage: string | null
  anthropic?: { key: 'valid' | 'invalid' | 'missing' | 'unreachable' | 'model_unavailable'; model: string; modelName: string | null; latencyMs: number | null; reason?: string | null }
}

async function serverChecks(): Promise<{ checks: Check[]; health: Health | null }> {
  const checks: Check[] = []
  let health: Health | null = null

  // 1. app server + deep Anthropic check
  try {
    const { v: r, ms } = await timed(() => fetch(CLAUDE_ENABLED ? '/api/health?deep=1' : '/api/health', { cache: 'no-store' }))
    if (!r.ok) throw new Error(String(r.status))
    health = (await r.json()) as Health
    checks.push({ name: 'App server', state: 'ok', detail: `Responding${health.region ? ` from ${health.region}` : ''}`, ms })
  } catch (e) {
    checks.push({ name: 'App server', state: 'fail', detail: `Not responding (${(e as Error).message || 'network error'})` })
  }

  if (!CLAUDE_ENABLED) return { checks, health }

  // 2. Claude key + model
  const a = health?.anthropic
  if (!health) checks.push({ name: 'Claude plan reading', state: 'fail', detail: 'Unknown: the server is not responding' })
  else if (!a || a.key === 'missing') checks.push({ name: 'Claude plan reading', state: 'warn', detail: 'Off: no ANTHROPIC_API_KEY set. Plans are read in the browser only.' })
  else if (a.key === 'valid') checks.push({ name: 'Claude plan reading', state: 'ok', detail: `Key works · model ${a.modelName ?? a.model}`, ms: a.latencyMs ?? undefined })
  else if (a.key === 'invalid') checks.push({ name: 'Claude plan reading', state: 'fail', detail: `The Anthropic API key was rejected. Replace it in Vercel and redeploy.${a.reason ? ` (${a.reason})` : ''}` })
  else if (a.key === 'model_unavailable') checks.push({ name: 'Claude plan reading', state: 'fail', detail: `Model “${a.model}” isn’t available to this key. Change ANTHROPIC_MODEL.${a.reason ? ` (${a.reason})` : ''}` })
  else checks.push({ name: 'Claude plan reading', state: 'warn', detail: `Couldn’t reach Anthropic just now. Plans fall back to browser reading.${a.reason ? ` (${a.reason})` : ''}`, ms: a.latencyMs ?? undefined })

  // 3. plan-reading endpoint is deployed and accepts this site (an empty request is rejected before any Claude call)
  try {
    const { v: r, ms } = await timed(() => fetch('/api/read-plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
    const j = (await r.json().catch(() => null)) as { error?: string } | null
    const code = j?.error
    if (code === 'bad_request' || code === 'not_configured') checks.push({ name: 'Plan reading endpoint', state: 'ok', detail: 'Deployed and accepting requests from this site', ms })
    else if (code === 'rate_limited') checks.push({ name: 'Plan reading endpoint', state: 'warn', detail: 'Deployed · your address has hit the per-visitor limit for now', ms })
    else if (code === 'forbidden') checks.push({ name: 'Plan reading endpoint', state: 'fail', detail: 'Rejects this site’s address. Add it to ALLOWED_ORIGINS.', ms })
    else checks.push({ name: 'Plan reading endpoint', state: 'fail', detail: `Unexpected reply (${r.status})`, ms })
  } catch {
    checks.push({ name: 'Plan reading endpoint', state: 'fail', detail: 'Not responding' })
  }
  return { checks, health }
}

function shortGpu(g: string) {
  const t = g.replace(/^ANGLE \((.*)\)$/, '$1').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/\s*Direct3D.*$/i, '').replace(/,\s*$/, '').trim()
  return t.length > 60 ? `${t.slice(0, t.lastIndexOf(' ', 58))}…` : t
}

function browserChecks(): Check[] {
  const out: Check[] = []
  // 3D
  try {
    const c = document.createElement('canvas')
    const gl2 = c.getContext('webgl2')
    const gl = gl2 ?? c.getContext('webgl')
    if (!gl) out.push({ name: '3D graphics (WebGL)', state: 'fail', detail: 'Not available: the 3D model can’t be shown. Turn on hardware acceleration or try another browser.' })
    else {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info')
      const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : ''
      const soft = /swiftshader|llvmpipe|software/i.test(gpu)
      out.push({ name: '3D graphics (WebGL)', state: soft ? 'warn' : 'ok', detail: `${gl2 ? 'WebGL 2' : 'WebGL 1'}${gpu ? ` · ${shortGpu(gpu)}` : ''}${soft ? ' · software rendering, 3D will be slow' : ''}` })
    }
  } catch {
    out.push({ name: '3D graphics (WebGL)', state: 'fail', detail: 'Not available' })
  }
  // autosave
  try {
    const k = 'ramani3d.statuscheck'
    localStorage.setItem(k, '1')
    localStorage.removeItem(k)
    out.push({ name: 'Autosave (local storage)', state: 'ok', detail: 'Your work is saved in this browser between visits' })
  } catch {
    out.push({ name: 'Autosave (local storage)', state: 'warn', detail: 'Blocked (private mode?). Save the project file to keep your work.' })
  }
  // PDF reader
  const workers = typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function'
  out.push({ name: 'PDF reading', state: workers ? 'ok' : 'warn', detail: workers ? 'Background reader supported' : 'Not supported here. Upload PNG or JPG instead.' })
  // file + image handling
  const files = typeof FileReader !== 'undefined' && !!document.createElement('canvas').getContext('2d')
  out.push({ name: 'Image upload', state: files ? 'ok' : 'fail', detail: files ? 'PNG, JPG and WebP supported' : 'This browser can’t read image files' })
  // full screen
  const fs = !!document.documentElement.requestFullscreen
  out.push({ name: 'Full-screen 3D view', state: fs ? 'ok' : 'warn', detail: fs ? 'Supported' : 'Not supported (common on iPhone). The 3D view still fills the page.' })
  // network
  out.push({ name: 'Connection', state: navigator.onLine ? 'ok' : 'fail', detail: navigator.onLine ? 'Online' : 'Offline' })
  return out
}

let running = false
async function run() {
  if (running) return
  running = true
  const again = $('again') as HTMLButtonElement
  again.disabled = true
  $('banner').dataset.state = 'run'
  $('bannerTitle').textContent = 'Checking…'
  $('bannerText').textContent = 'Running the checks below.'
  $('server').replaceChildren(...(CLAUDE_ENABLED ? ['App server', 'Claude plan reading', 'Plan reading endpoint'] : ['App server']).map((n) => row({ name: n, state: 'run', detail: 'Checking…' })))
  $('browser').replaceChildren(...browserChecks().map(row))

  const { checks, health } = await serverChecks()
  $('server').replaceChildren(...checks.map(row))
  const browser = browserChecks()
  $('browser').replaceChildren(...browser.map(row))

  const server = (n: string) => checks.find((c) => c.name === n)?.state ?? 'ok'
  let state: State, title: string, text: string
  if (server('App server') === 'fail' || server('Plan reading endpoint') === 'fail') {
    state = 'fail'; title = 'Service problem'; text = 'Part of the service isn’t working. Uploads may fail until it’s fixed.'
  } else if (server('Claude plan reading') === 'fail') {
    state = 'fail'; title = 'Claude reading is failing'; text = 'The app works, but plans are only read in the browser until the Claude setting is fixed.'
  } else if (server('Claude plan reading') === 'warn') {
    state = 'warn'; title = 'Running without Claude'; text = 'Everything works. Plans are read in the browser only, without Claude’s checks.'
  } else {
    state = 'ok'; title = 'All systems operational'
    text = CLAUDE_ENABLED ? 'Upload, Claude reading with up to 3 checks, and the 3D model are all working.' : 'Upload, in-browser plan reading and the 3D model are all working.'
  }
  if (state !== 'fail' && browser.some((c) => c.state === 'fail')) {
    state = 'warn'; title = `${title} · this browser is limited`; text += ' Some features won’t work in this browser; see below.'
  }
  $('banner').dataset.state = state
  $('bannerTitle').textContent = title
  $('bannerText').textContent = text

  const meta = $('meta')
  const add = (k: string, v: string) => {
    const dt = document.createElement('dt')
    dt.textContent = k
    const dd = document.createElement('dd')
    dd.textContent = v
    meta.append(dt, dd)
  }
  meta.replaceChildren()
  if (health) {
    add('Environment', health.env)
    add('Commit', health.commit ? `${health.commit}${health.commitMessage ? ` · ${health.commitMessage}` : ''}` : 'unknown')
    add('Region', health.region ?? 'unknown')
    if (CLAUDE_ENABLED) add('Model', health.anthropic?.model ?? '–')
  }
  add('Checked', new Date().toLocaleString())
  again.disabled = false
  running = false
}

$('again').onclick = () => void run()
void run()
setInterval(() => { if (document.visibilityState === 'visible') void run() }, 60_000)
