import type { Attempt } from './pipeline'
import type { Project } from './types'
import { len, solidPieces } from './geometry'
import { darkChrome } from './chrome'

/**
 * Full-screen build screen shown while the plan is read and checked.
 * It runs for at least `minMs`; progress follows the clock, slows down if the
 * work takes longer, and only reaches 100 % once the work is done.
 */
export class Loader {
  private root: HTMLDivElement
  private pctEl: HTMLElement
  private barEl: HTMLElement
  private stageEl: HTMLElement
  private listEl: HTMLOListElement
  private svg: SVGSVGElement
  private capEl: HTMLElement
  private t0 = performance.now()
  private shown = 0
  private done = false
  private raf = 0
  private last = performance.now()
  private outroTimers: number[] = []
  private resolveFinish: (() => void) | null = null
  onStop: (() => void) | null = null

  constructor(image: string, private w: number, private h: number, private minMs = 20000) {
    const r = document.createElement('div')
    r.className = 'loader'
    r.setAttribute('role', 'dialog')
    r.setAttribute('aria-modal', 'true')
    r.setAttribute('aria-label', 'Building your 3D model')
    r.innerHTML = `
      <div class="ld-left">
        <p class="ld-kicker"><span class="ld-dot"></span>Building your 3D model</p>
        <div class="ld-pct" aria-live="off"><b>0</b><span>%</span></div>
        <div class="ld-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        <p class="ld-stage" role="status" aria-live="polite">Reading the drawing</p>
        <ol class="ld-attempts"></ol>
        <button class="btn-line sm ld-stop" type="button">Stop and use the best so far</button>
      </div>
      <div class="ld-right">
        <div class="ld-plan">
          <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
          <div class="ld-frame">
            <img alt="" />
            <svg class="ld-svg" preserveAspectRatio="xMidYMid meet"></svg>
            <div class="ld-scan"></div>
          </div>
        </div>
        <p class="ld-cap">Reading your drawing</p>
      </div>`
    this.root = r
    this.pctEl = r.querySelector('.ld-pct b')!
    this.barEl = r.querySelector('.ld-bar i')!
    this.stageEl = r.querySelector('.ld-stage')!
    this.listEl = r.querySelector('.ld-attempts')!
    this.svg = r.querySelector('.ld-svg')!
    this.capEl = r.querySelector('.ld-cap')!
    const img = r.querySelector('img')!
    img.src = image
    const frame = r.querySelector<HTMLElement>('.ld-frame')!
    frame.style.aspectRatio = `${w} / ${h}`
    frame.style.setProperty('--ar', String(w / h))
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    r.querySelector<HTMLButtonElement>('.ld-stop')!.onclick = (e) => {
      ;(e.currentTarget as HTMLButtonElement).disabled = true
      ;(e.currentTarget as HTMLButtonElement).textContent = 'Stopping…'
      this.onStop?.()
    }
    document.body.append(r)
    darkChrome('loader', true)
    requestAnimationFrame(() => r.classList.add('in'))
    this.loop()
  }

  private loop = () => {
    const el = performance.now() - this.t0
    const t = el / this.minMs
    let target: number
    if (this.done && el >= this.minMs) target = 1
    else if (t < 1) target = (this.done ? 1 : 0.92) * easeInOut(t)
    else target = 0.92 + 0.07 * (1 - Math.exp(-(el - this.minMs) / 25000)) // work still running: creep
    const now = performance.now()
    const dt = Math.min(500, now - this.last)
    this.last = now
    this.shown += (target - this.shown) * (1 - Math.exp(-dt / (target === 1 ? 90 : 160)))
    if (target === 1 && this.shown > 0.995) this.shown = 1
    const v = Math.floor(this.shown * 100)
    this.pctEl.textContent = String(v)
    this.barEl.style.width = `${this.shown * 100}%`
    this.barEl.parentElement!.setAttribute('aria-valuenow', String(v))
    if (this.shown >= 1 && this.resolveFinish) {
      const f = this.resolveFinish
      this.resolveFinish = null
      f()
      return
    }
    this.raf = requestAnimationFrame(this.loop)
  }

  stage(text: string) {
    this.stageEl.textContent = text
  }

  attempts(list: Attempt[]) {
    this.listEl.replaceChildren(
      ...list.map((a, i) => {
        const li = document.createElement('li')
        li.className = `${a.state}${a.best ? ' best' : ''}`
        const n = document.createElement('span')
        n.className = 'n'
        n.textContent = String(i).padStart(2, '0')
        const t = document.createElement('div')
        t.className = 't'
        const b = document.createElement('b')
        b.textContent = a.label
        t.append(b)
        if (a.note) {
          const s = document.createElement('small')
          s.textContent = a.note
          t.append(s)
        }
        const s = document.createElement('span')
        s.className = 's'
        s.textContent = a.state === 'run' ? '…' : a.score != null ? `${Math.round(a.score * 100)}%` : a.state === 'fail' ? '×' : '–'
        li.append(n, t, s)
        return li
      }),
    )
  }

  /** Draw the latest reading over the plan thumbnail. */
  candidate(p: Project, score: number) {
    const parts: string[] = []
    for (const w of p.walls) {
      const L = len(w)
      if (L < 1) continue
      const ux = (w.b.x - w.a.x) / L, uy = (w.b.y - w.a.y) / L
      const sw = Math.max(this.w, this.h) / 220
      for (const [s0, s1] of solidPieces(w)) {
        parts.push(`<line class="w" x1="${w.a.x + ux * s0}" y1="${w.a.y + uy * s0}" x2="${w.a.x + ux * s1}" y2="${w.a.y + uy * s1}" stroke-width="${sw}"/>`)
      }
      for (const o of w.openings) {
        parts.push(`<line class="${o.kind}" x1="${w.a.x + ux * (o.at - o.w / 2)}" y1="${w.a.y + uy * (o.at - o.w / 2)}" x2="${w.a.x + ux * (o.at + o.w / 2)}" y2="${w.a.y + uy * (o.at + o.w / 2)}" stroke-width="${sw * 1.4}"/>`)
      }
    }
    this.svg.innerHTML = `<g class="draw">${parts.join('')}</g>`
    this.capEl.textContent = `${p.walls.length} walls · ${Math.round(score * 100)}% match with your drawing`
  }

  /** Resolves once the screen reaches 100 % (never before `minMs`). Fills any time left with the build stages. */
  finish(outro: string[] = []): Promise<void> {
    this.done = true
    const left = this.minMs - (performance.now() - this.t0)
    if (outro.length && left > 1500) {
      const step = left / outro.length
      outro.forEach((t, i) => this.outroTimers.push(window.setTimeout(() => this.stage(t), i * step)))
    }
    return new Promise((res) => {
      this.resolveFinish = res
    })
  }

  /** Reveal: the screen opens up onto the model behind it. */
  async reveal() {
    cancelAnimationFrame(this.raf)
    this.outroTimers.forEach(clearTimeout)
    this.stage('Ready')
    this.root.classList.add('out')
    await new Promise((r) => setTimeout(r, 900))
    this.root.remove()
    darkChrome('loader', false)
  }
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
