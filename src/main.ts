import './style.css'
import { zipSync } from 'fflate'
import { Editor, type Focus, type Tool } from './editor'
import { Viewer } from './viewer'
import { exteriorDoors, findRooms, planOfLevel, type ExteriorDoor } from './rooms'
import { fromPx, level, readProject, rescale, toFile, toPx, wallsToMetres, type PlanPx, type Railing } from './model'
import * as storage from './storage'
import { endNames, freeStretch, roomAt, wallBounds } from './geometry'
import type { Rect } from './env/model'
import type { Entry } from './env/presets'
import { createProjectStore } from './store'
import { drawSamplePlan } from './sample'
import { dataUrlToBlob, loadImage, loadPlanFile, saveFile } from './io'
import { aiErrorText, aiMode, readPlanWithClaude } from './ai'
import { runPipeline } from './pipeline'
import { ROOF_STYLES, type RoofStyle } from './roof'
import { thicknessOf, wallType, wallTypeById, WALL_TYPES } from './build/walltypes'
import { addFloor, alignToBelow, levelAbove, levelsByHeight, shiftLevel, stairShape, storeyRise, underlayOf, type NewFloorFrom } from './build/levels'
import { DOOR_STYLES, DOOR_WIDTHS, WALL_THICKNESS, WINDOW_STYLES, WINDOW_WIDTHS, styleOf, type DoorStyle, type WindowStyle } from './types'
import type { TextBox } from './ocr'
import { Loader } from './loader'
import { DEFAULTS, ROOM_TYPES, emptyPlanPx, len, roomColor, uid, type Room, type RoomType } from './types'
import { darkChrome } from './chrome'
import { FINISHES, finishOf, type FinishId } from './finish'
import { DEMOS, demoById, demoFacts, demoProject } from './demos'
import { PalettePanel } from './palette-panel'
import { FLOOR_MATS, type FloorMat } from './palette'

{
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text) e.textContent = text
    return e
  }
  const fmt = (n: number, d = 2) => n.toFixed(d)

  // ------------------------------------------------------------------ state
  /** the plan: one store, the single source of truth (see store.ts) */
  const ps = createProjectStore()
  let rooms: Room[] = []
  let doorsOut: ExteriorDoor[] = []
  const P = () => ps.project
  /** the level being edited, and room finding on it (all in metres) */
  const lv = () => level(P())
  const roomPlan = () => planOfLevel(lv(), underlayOf(P(), lv()))
  /** the lowest floor: the main entrance and the walk start there */
  const groundLevel = () => P().levels[levelsByHeight(P())[0]]
  let step = 1
  let reached = 1
  let isDemo = false
  let palPanel: PalettePanel | null = null
  let analysing = false
  let aiReady = false
  let sens = 1
  const opts: { furniture: boolean; underlay: boolean; labels: boolean } = { furniture: true, underlay: false, labels: true }
  /** 3D: show floors up to this one (undefined: all, with the roof) */
  let showUpTo: number | undefined
  /** rule-check flags on the plan, and the open Site & rules panel */
  let flagsOn = false
  let rulesPanel: { refresh(): void } | null = null
  type Stage = { id: string; label: string; state: 'wait' | 'run' | 'done' | 'skip'; detail: string }
  let stages: Stage[] = []
  let lastMatch: { score: number; best: string; tries: number } | null = null

  const editor = new Editor($('sheet'))
  let viewer: Viewer | null = null

  // ------------------------------------------------------------------ steps
  interface StepDef { title: string; lead: string; next: string; focus: Focus; tools: Tool[] }
  const STEPS: Record<number, StepDef> = {
    2: { title: 'Analyse', lead: 'Reading the drawing to learn its walls, openings, rooms and scale.', next: 'Review the results', focus: 'none', tools: [] },
    3: { title: 'Scale', lead: 'Every size comes from this. Check it against a dimension you know.', next: 'Scale is right', focus: 'scale', tools: ['scale', 'pan'] },
    4: { title: 'Walls', lead: 'Red lines are the walls found on your drawing. Draw any that are missing and delete extras.', next: 'Walls are right', focus: 'walls', tools: ['select', 'wall', 'trace', 'room', 'stair', 'dim', 'tape', 'pan'] },
    5: { title: 'Doors & windows', lead: 'Yellow marks doors, blue marks windows. Click one to change it, or add what’s missing.', next: 'Doors & windows are right', focus: 'openings', tools: ['select', 'door', 'window', 'dim', 'tape', 'pan'] },
    6: { title: 'Rooms', lead: 'Each closed space is a room. Name it and set its type; floors and furniture follow.', next: 'Rooms are right', focus: 'rooms', tools: ['select', 'label', 'room', 'void', 'dim', 'tape', 'pan'] },
    7: { title: 'Entrance', lead: 'Pick the main door. The walk-through starts on its doorstep.', next: 'Build the 3D model', focus: 'entrance', tools: ['entrance', 'pan'] },
  }
  const TOOL: Record<Tool, { label: string; key: string; icon: string }> = {
    select: { label: 'Select', key: 'V', icon: 'M5 3l14 8-6 1.6L10 19z' },
    wall: { label: 'Draw wall · drag, or click point to point', key: 'W', icon: 'M4 20 20 4' },
    trace: { label: 'Trace wall · click a wall on the drawing', key: 'T', icon: 'M4 18h16M4 6h16M7 18V6m10 12V6' },
    room: { label: 'Draw room · drag a rectangle', key: 'R', icon: 'M4 5h16v14H4z' },
    door: { label: 'Add door', key: 'D', icon: 'M5 20h4M5 20V6a14 14 0 0 1 14 14H9' },
    window: { label: 'Add window', key: 'N', icon: 'M3 9h18M3 12h18M3 15h18M3 7v10M21 7v10' },
    label: { label: 'Name a space', key: 'L', icon: 'M4 12V4h8l8 8-8 8z' },
    stair: { label: 'Stair · drag from its foot the way it goes up', key: 'U', icon: 'M4 20h4v-4h4v-4h4V8h4' },
    void: { label: 'Void · drag over a double-height space on an upper floor', key: 'O', icon: 'M4 4h16v16H4zM4 4l16 16M20 4 4 20' },
    dim: { label: 'Dimension · click two points, then where the line goes', key: 'K', icon: 'M3 17h18M3 13v8M21 13v8M8 17l-2 2M18 17l-2 2M7 5h10' },
    tape: { label: 'Tape measure · click two points', key: 'M', icon: 'M4 8h16v8H4zM8 8v3M12 8v4M16 8v3' },
    scale: { label: 'Measure', key: 'S', icon: 'M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2' },
    pan: { label: 'Pan', key: 'H', icon: 'M12 3v18M3 12h18' },
    entrance: { label: 'Pick entrance', key: 'E', icon: 'M4 21h16M7 21V4h10v17M14 12h.01' },
  }

  // ------------------------------------------------------------------ phones: the step panel is a bottom sheet
  const phoneSheet = matchMedia('(max-width: 860px) and (min-height: 521px)')
  type Sheet = 'min' | 'half' | 'full'
  function setSheet(st: Sheet) {
    $('desk').dataset.sheet = st
    const g = $('sheetGrip')
    g.setAttribute('aria-expanded', String(st !== 'min'))
    g.setAttribute('aria-label', st === 'full' ? 'Make the panel smaller' : 'Show more of the panel')
  }
  {
    const grip = $('sheetGrip'), panel = $('panel'), desk = $('desk')
    setSheet('half')
    let start: { y: number; h: number } | null = null
    let moved = false
    const end = (y: number | null) => {
      if (!start) return
      desk.classList.remove('dragging')
      const h = y === null ? start.h : start.h - (y - start.y)
      start = null
      panel.style.height = ''
      const cur = desk.dataset.sheet as Sheet
      // a tap flips between half and full; a drag settles on the nearest size
      if (!moved) setSheet(cur === 'full' ? 'half' : 'full')
      else setSheet(h < innerHeight * 0.24 ? 'min' : h < innerHeight * 0.58 ? 'half' : 'full')
    }
    grip.addEventListener('pointerdown', (e) => {
      if (!phoneSheet.matches) return
      start = { y: e.clientY, h: panel.getBoundingClientRect().height }
      moved = false
      grip.setPointerCapture(e.pointerId)
      desk.classList.add('dragging')
    })
    grip.addEventListener('pointermove', (e) => {
      if (!start) return
      const dy = e.clientY - start.y
      if (Math.abs(dy) > 6) moved = true
      if (moved) panel.style.height = `${Math.min(innerHeight - 156, Math.max(96, start.h - dy))}px`
    })
    grip.addEventListener('pointerup', (e) => end(e.clientY))
    grip.addEventListener('pointercancel', () => { moved = true; end(null) })
    // keyboard: Enter/Space on the handle
    grip.addEventListener('click', (e) => { if (e.detail === 0) setSheet(desk.dataset.sheet === 'full' ? 'half' : 'full') })
    // touching the plan while the sheet covers most of it brings the plan back
    document.querySelector('.sheet-wrap')!.addEventListener('pointerdown', () => { if (phoneSheet.matches && desk.dataset.sheet === 'full') setSheet('half') })
  }

  /** there is something to work on: a drawing, or walls drawn without one (the demo buildings) */
  const hasPlan = () => !!P().underlay.image || P().levels.some((l) => l.walls.length > 0)
  function goStep(n: number) {
    if (n > 1 && !hasPlan()) n = 1
    if (n === 8 && !hasWebGL()) {
      alertBox('This browser or device can’t show 3D (WebGL is off or unsupported). Try an up-to-date Chrome, Edge, Firefox or Safari, or turn on hardware acceleration.')
      n = Math.min(7, Math.max(2, reached))
    }
    if (n !== 8) { closeEnvStudio(); palPanel?.close() }
    if (n !== step && n >= 2 && n <= 7) setSheet('half')
    step = n
    reached = Math.max(reached, n)
    $('start').hidden = n !== 1
    $('appfoot').hidden = n !== 1
    $('desk').hidden = n < 2 || n > 7
    $('studio').hidden = n !== 8
    darkChrome('studio', n === 8)
    for (const li of document.querySelectorAll<HTMLLIElement>('#stepper li')) {
      const s = Number(li.dataset.step)
      li.classList.toggle('now', s === n)
      li.classList.toggle('done', s < n || (s <= reached && s !== n))
      li.classList.toggle('locked', s > reached || (s > 1 && !hasPlan()))
    }
    document.querySelector<HTMLLIElement>(`#stepper li[data-step="${n}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' })
    if ((n === 3 || n === 7) && lv() !== groundLevel()) {
      // the scale and the main entrance belong to the ground floor
      P().active = P().levels.indexOf(groundLevel())
      rooms = findRooms(roomPlan())
      refreshCandidates()
      editor.setProject(P(), rooms, true)
    }
    if (n >= 2 && n <= 7) {
      const d = STEPS[n]
      $('stepNum').textContent = String(n).padStart(2, '0')
      $('stepTitle').textContent = d.title
      $('stepLead').textContent = d.lead
      $('next').textContent = d.next
      editor.setFocus(d.focus)
      renderTools()
      selectTool(d.tools[0] ?? 'select', true)
      editor.sel = null
      refreshCandidates()
      editor.render()
      status('')
      renderPanel()
      requestAnimationFrame(() => { editor.fit(); editor.render() })
    }
    renderFloorBar()
    if (n === 8) openStudio()
    else if (viewer && viewer.mode === 'walk') viewer.setMode('orbit')
    if (n !== 8 && document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    persist()
    window.scrollTo({ top: 0 })
  }
  for (const li of document.querySelectorAll<HTMLLIElement>('#stepper li')) {
    li.querySelector('button')!.onclick = () => {
      const s = Number(li.dataset.step)
      if (analysing || s > reached || (s > 1 && !hasPlan())) return
      goStep(s)
    }
  }
  $('home').onclick = (e) => { e.preventDefault(); if (!analysing) goStep(1) }
  $('back').onclick = () => { if (!analysing) goStep(Math.max(1, step - 1)) }
  $('next').onclick = () => { if (!analysing) goStep(step + 1) }

  // ------------------------------------------------------------------ tools
  function renderTools() {
    const bar = $('floattools')
    bar.replaceChildren()
    for (const t of STEPS[step]?.tools ?? []) {
      const m = TOOL[t]
      const b = el('button')
      b.type = 'button'
      b.dataset.tool = t
      b.title = `${m.label} (${m.key})`
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${m.icon}"/></svg>`
      // the name always; how to use it only while the tool is on, so the bar stays one row
      const [name, how] = m.label.split(' · ')
      const sp = el('span', '', name)
      if (how) sp.append(el('small', '', ` · ${how}`))
      b.append(sp)
      b.onclick = () => selectTool(t)
      bar.append(b)
    }
  }
  const HINT: Partial<Record<Tool, string>> = {
    wall: 'Drag, or click point to point. Walls snap to 15° steps (Shift: any angle) and to other walls. Double-click or Esc to finish a run.',
    trace: 'Click on a wall line in the drawing: the wall is added at its drawn length and thickness.',
    room: 'Drag a rectangle to add a room: four walls and a name tag.',
    door: 'Pick a type and width above, then click a wall. Drag the ends to resize; X flips the swing, Shift+X the hinge.',
    window: 'Pick a type, width and sill height above, then click a wall. Drag the ends to resize.',
    select: 'Click to select. Drag a wall to move it (joined walls follow); double-click a wall to split it.',
    label: 'Click inside a space to name it.',
    scale: 'Click both ends of a dimension you know, then type its length.',
    pan: 'Drag to move the drawing. Scroll or pinch to zoom.',
  }
  function selectTool(t: Tool, quiet = false) {
    editor.setTool(t)
    for (const b of document.querySelectorAll<HTMLButtonElement>('#floattools button')) b.classList.toggle('on', b.dataset.tool === t)
    renderToolOpts(t)
    if (!quiet && HINT[t]) status(HINT[t]!)
  }

  /** Second bar under the tools: settings for what the current tool makes. */
  function renderToolOpts(t: Tool) {
    const bar = $('toolopts')
    bar.replaceChildren()
    const o = editor.opts
    const chips = <T extends string | number | null>(label: string, items: { v: T; label: string }[], cur: T, set: (v: T) => void) => {
      const g = el('div', 'opt-group')
      g.append(el('span', 'opt-label', label))
      for (const it of items) {
        const b = el('button', it.v === cur ? 'on' : '', it.label) as HTMLButtonElement
        b.type = 'button'
        b.onclick = () => { set(it.v); renderToolOpts(t) }
        g.append(b)
      }
      bar.append(g)
    }
    if (t === 'wall' || t === 'room') {
      chips<number | null>('Thickness', [{ v: null, label: 'Like the plan' }, ...WALL_THICKNESS.map((w) => ({ v: w.m, label: w.label }))], o.wallT, (v) => { o.wallT = v })
    } else if (t === 'door') {
      chips('Type', DOOR_STYLES.map((d) => ({ v: d.id, label: d.label })), o.doorStyle, (v) => {
        o.doorStyle = v as DoorStyle
        if (v === 'double' && o.doorW < 1.2) o.doorW = 1.5
        if (v === 'sliding' && o.doorW < 1.2) o.doorW = 1.8
        if (v === 'single' && o.doorW > 1.0) o.doorW = 0.9
      })
      chips('Width', DOOR_WIDTHS.map((w) => ({ v: w, label: `${w} m` })), o.doorW, (v) => { o.doorW = v })
    } else if (t === 'window') {
      chips('Type', WINDOW_STYLES.map((d) => ({ v: d.id, label: d.label })), o.windowStyle, (v) => { o.windowStyle = v as WindowStyle })
      chips('Width', WINDOW_WIDTHS.map((w) => ({ v: w, label: `${w} m` })), o.windowW, (v) => { o.windowW = v })
      chips('Sill', [0.3, 0.6, 0.9, 1.2, 1.5].map((m) => ({ v: m, label: `${m} m` })), o.sill, (v) => { o.sill = v })
    }
    bar.hidden = !bar.childElementCount
  }

  // ------------------------------------------------------------------ status
  function status(text: string, o: { warn?: boolean; strong?: string; actions?: { label: string; fn: () => void }[] } = {}) {
    const box = step === 8 ? $('hudStatus') : $('status')
    box.textContent = ''
    box.classList.toggle('warn', !!o.warn)
    if (!text) return
    if (o.strong) box.append(el('b', '', o.strong), ' ')
    box.append(text)
    for (const a of o.actions ?? []) {
      const b = el('button', '', a.label)
      b.type = 'button'
      b.onclick = a.fn
      box.append(b)
    }
    if (step === 8) {
      clearTimeout((box as unknown as { _t: number })._t)
      ;(box as unknown as { _t: number })._t = window.setTimeout(() => (box.textContent = ''), 4500)
    }
  }

  // ------------------------------------------------------------------ history (labelled changes, see store.ts)
  function resetHistory() { ps.resetHistory() }
  function commit(label?: string) {
    ps.commit(label)
    refresh()
    persist()
  }
  /** the Cost panel, while open */
  let costPanel: { refresh(): void } | null = null
  function afterHistory(verb: string, label: string | null) {
    if (!label) return
    if (document.getElementById('boqDlg')) costPanel?.refresh()
    editor.sel = null
    refresh()
    persist()
    status(`${verb}: ${label.toLowerCase()}.`)
  }
  function undo() { afterHistory('Undone', ps.undo()) }
  function redo() { afterHistory('Redone', ps.redo()) }
  function refreshCandidates() {
    const g = groundLevel()
    doorsOut = exteriorDoors(planOfLevel(g, underlayOf(P(), g)))
    const e = P().entrance
    if (e && !P().levels.some((l) => l.walls.some((w) => w.id === e.wallId && w.openings.some((o) => o.id === e.openingId && o.kind === 'door')))) P().entrance = null
    editor.candidates = new Set(lv() === g ? doorsOut.map((d) => d.openingId) : [])
    editor.entranceId = P().entrance?.openingId ?? null
  }
  function refresh() {
    rooms = findRooms(roomPlan())
    refreshCandidates()
    editor.setProject(P(), rooms)
    ;($('undo') as HTMLButtonElement).disabled = !ps.canUndo
    ;($('redo') as HTMLButtonElement).disabled = !ps.canRedo
    if (step >= 2 && step <= 7) { renderPanel(); renderFloorBar() }
    if (step === 8) { buildModel(false); if (hudWired) syncRoofHud() }
    if (flagsOn) void updateFlags().then(() => { if (step >= 2 && step <= 7) renderFloorBar() })
    if (document.getElementById('rulesDlg')) rulesPanel?.refresh()
  }

  // ------------------------------------------------------------------ floors
  const levelLabel = (i: number) => {
    const l = P().levels[i]
    const e = l.elevation
    return `${l.name || `Level ${i + 1}`} (${e >= 0 ? '+' : '−'}${Math.abs(e).toFixed(3)})`
  }
  function switchFloor(i: number) {
    if (i === P().active || !P().levels[i]) return
    P().active = i
    editor.sel = null
    rooms = findRooms(roomPlan())
    refreshCandidates()
    editor.setProject(P(), rooms, true)
    if (step >= 2 && step <= 7) { renderPanel(); renderFloorBar() }
    if (step === 8) buildModel(false)
    persist()
    status(`Editing the ${P().levels[i].name.toLowerCase() || 'floor'}.`)
  }
  // ------------------------------------------------------------------ site & rules
  async function updateFlags() {
    if (!flagsOn) { if (editor.flags) { editor.flags = null; editor.render() } return }
    const r = await import('./rules/rules')
    const s = r.siteOf(P())
    editor.flags = { findings: r.checkProject(P()), plot: r.plotCorners(P(), s), buildLine: r.buildingLine(P(), s), ground: levelsByHeight(P()).find((i) => P().levels[i].walls.length) ?? 0 }
    editor.render()
  }
  async function openRulesPanel() {
    const { openRules } = await import('./rules/panel')
    rulesPanel = openRules({
      project: P,
      commit: (l) => commit(l),
      showOnPlan: (on) => {
        const first = on && !flagsOn
        flagsOn = on
        void updateFlags().then(() => {
          if (step >= 2 && step <= 7) renderFloorBar()
          // the plot is bigger than the drawing: bring it into view
          const pl = editor.flags?.plot
          if (first && pl) editor.fitPlan({ x0: Math.min(...pl.map((q) => q.x)) - 1, y0: Math.min(...pl.map((q) => q.y)) - 1, x1: Math.max(...pl.map((q) => q.x)) + 1, y1: Math.max(...pl.map((q) => q.y)) + 1 })
        })
      },
      goToFloor: (li) => switchFloor(li),
    })
  }
  function renderFloorBar() {
    const bar = $('floorBar')
    bar.hidden = !(step >= 4 && step <= 6)
    if (bar.hidden) return
    bar.replaceChildren()
    const sel = document.createElement('select')
    sel.setAttribute('aria-label', 'Floor')
    for (const i of [...levelsByHeight(P())].reverse()) sel.append(new Option(levelLabel(i), String(i)))
    sel.value = String(P().active)
    sel.onchange = () => switchFloor(Number(sel.value))
    const add = el('button', 'btn-line sm', '+ Floor') as HTMLButtonElement
    add.type = 'button'
    add.title = 'Add a floor above'
    add.onclick = () => addFloorDialog()
    const set = el('button', 'btn-line sm', 'Floor settings') as HTMLButtonElement
    set.type = 'button'
    set.onclick = () => floorSettings()
    const lab = el('span', 'fb-label', 'Floor')
    const rules = el('button', `btn-line sm${flagsOn ? ' on' : ''}`, 'Site & rules') as HTMLButtonElement
    rules.type = 'button'
    rules.id = 'rulesBtn'
    rules.title = 'The plot, setbacks, coverage, room sizes and windows, checked against the planning and building regulations'
    rules.onclick = () => void openRulesPanel()
    if (flagsOn && editor.flags) {
      const n = editor.flags.findings.filter((f) => f.status === 'fail').length
      const b = el('span', `fb-badge${n ? ' bad' : ''}`, n ? String(n) : '✓')
      b.title = n ? `${n} rule${n === 1 ? '' : 's'} not met` : 'All rules met'
      rules.append(b)
    }
    bar.append(lab, sel, add, set, rules)
  }
  /** a small dialog: title, intro, body, and buttons; resolves with the button pressed */
  function dialog(titleText: string, intro: string, body: HTMLElement[], buttons: { label: string; value: string; red?: boolean }[]): Promise<string | null> {
    return new Promise((done) => {
      const m = el('div', 'modal')
      const f = el('form', 'sheet-card') as HTMLFormElement
      const row = el('div', 'row')
      const close = (v: string | null) => { m.remove(); done(v) }
      for (const b of buttons) {
        const x = el('button', b.red ? 'btn-red sm' : 'btn-line sm', b.label) as HTMLButtonElement
        x.type = b.red ? 'submit' : 'button'
        x.onclick = (e) => { e.preventDefault(); close(b.value) }
        row.append(x)
      }
      f.append(el('h2', '', titleText), el('p', 'mute', intro), ...body, row)
      f.onsubmit = (e) => { e.preventDefault(); close(buttons.find((b) => b.red)?.value ?? null) }
      m.append(f)
      m.onclick = (e) => { if (e.target === m) close(null) }
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(null) })
      document.body.append(m)
      ;(f.querySelector('input, select, button') as HTMLElement | null)?.focus()
    })
  }
  async function addFloorDialog() {
    const order = levelsByHeight(P())
    const top = P().levels[order[order.length - 1]]
    const opts2: { v: string; label: string }[] = [
      { v: 'outside', label: `The outside walls of the ${top.name.toLowerCase()}, with their windows (doors become windows)` },
      { v: 'all', label: `All the walls of the ${top.name.toLowerCase()}` },
      { v: 'file', label: 'Read it from its own drawing (PDF or image), lined up with the floor below' },
      { v: 'empty', label: 'Nothing: I’ll draw it' },
    ]
    const box = el('div', 'radio-list')
    opts2.forEach((o, k) => {
      const l = el('label')
      const r = document.createElement('input')
      r.type = 'radio'; r.name = 'from'; r.value = o.v; r.checked = k === 0
      l.append(r, ` ${o.label}`)
      box.append(l)
    })
    const res = await dialog('Add a floor', `The new floor goes above the ${top.name.toLowerCase()}, ${top.wallHeight.toFixed(2)} m walls plus a 150 mm slab up. Start it with:`, [box], [{ label: 'Cancel', value: 'cancel' }, { label: 'Add floor', value: 'ok', red: true }])
    if (res !== 'ok') return
    const from = (box.querySelector('input:checked') as HTMLInputElement).value
    if (from === 'file') {
      const inp = document.createElement('input')
      inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp,application/pdf,.pdf'
      inp.onchange = () => { const f = inp.files?.[0]; if (f) void readFloorFile(f) }
      inp.click()
      return
    }
    const i = addFloor(P(), from as NewFloorFrom)
    P().active = i
    commit(`Add ${P().levels[i].name.toLowerCase()}`)
    editor.setProject(P(), rooms, true)
    status(`${P().levels[i].name} added at +${P().levels[i].elevation.toFixed(3)} m. Draw its walls, or add a stair on the floor below (U).`)
  }
  /** read an upper floor from its own drawing, then line it up with the floor below */
  async function readFloorFile(file: File) {
    status('Reading the floor’s drawing… this takes a little while.')
    try {
      const pl = await loadPlanFile(file)
      const img = await loadImage(pl.dataUrl)
      const base = { ...emptyPlanPx(), name: pl.name || file.name, image: pl.dataUrl, imgW: pl.w, imgH: pl.h }
      const res = await runPipeline(img, base, { ai: false, demo: false, texts: pl.texts }, { stage: (t) => status(`${t}…`), attempts: () => {}, candidate: () => {} }, new AbortController().signal)
      const read = fromPx(res.project)
      const order = levelsByHeight(P())
      const below = P().levels[order[order.length - 1]]
      const i = addFloor(P(), 'empty')
      const nl = P().levels[i]
      nl.walls = level(read).walls
      nl.labels = level(read).labels
      nl.underlay = read.underlay
      const m = alignToBelow(nl, below)
      P().active = i
      commit(`Add ${nl.name.toLowerCase()} from its drawing`)
      editor.setProject(P(), rooms, true)
      status(`${nl.name} read: ${nl.walls.length} walls, ${nl.labels.length} names, moved ${fmt(Math.hypot(m.dx, m.dy))} m to sit on the floor below. Check it lines up; Floor settings can move it.`)
    } catch (e) {
      alertBox(`That drawing couldn’t be read. ${(e as Error)?.message ?? ''}`)
    }
  }
  async function floorSettings() {
    const i = P().active, l = lv()
    const num = (v: number, step_ = 0.01) => { const x = document.createElement('input'); x.type = 'number'; x.step = String(step_); x.value = String(Math.round(v * 1000) / 1000); return x }
    const name = document.createElement('input'); name.type = 'text'; name.value = l.name
    const elev = num(l.elevation), wh = num(l.wallHeight), sl = num(l.slab ?? 0.15), mx = num(0, 0.05), my = num(0, 0.05)
    const isGround = levelsByHeight(P())[0] === i
    const grid = el('div', 'draw-grid')
    const f = (label: string, e: HTMLElement, wide = false) => { const x = el('label', `fld${wide ? ' wide' : ''}`); x.append(el('span', '', label), e); return x }
    grid.append(f('Name', name, true), f('Floor level (m above the ground floor)', elev), f('Wall height, floor to ceiling (m)', wh), f('Slab thickness under this floor (m)', sl), el('span'), f('Move this floor across (m, + is right)', mx), f('Move this floor down the sheet (m)', my))
    if (isGround) elev.disabled = true
    const buttons = [{ label: 'Cancel', value: 'cancel' }, ...(P().levels.length > 1 ? [{ label: 'Delete floor', value: 'delete' }] : []), { label: 'Save', value: 'ok', red: true }]
    const res = await dialog(`${l.name} settings`, 'Change its name, level and heights, or move everything on it to line it up with the floor below.', [grid], buttons)
    if (res === 'delete') {
      const ok = await dialog(`Delete the ${l.name.toLowerCase()}?`, `Its ${l.walls.length} walls, names, stairs and dimensions go with it. Undo brings it back.`, [], [{ label: 'Keep it', value: 'no' }, { label: 'Delete', value: 'yes', red: true }])
      if (ok !== 'yes') return
      P().levels.splice(i, 1)
      P().active = levelsByHeight(P())[0]
      commit(`Delete ${l.name.toLowerCase()}`)
      editor.setProject(P(), rooms, true)
      return
    }
    if (res !== 'ok') return
    l.name = name.value.trim() || l.name
    if (!isGround && isFinite(parseFloat(elev.value))) l.elevation = parseFloat(elev.value)
    const h = parseFloat(wh.value), t = parseFloat(sl.value), dx = parseFloat(mx.value) || 0, dy = parseFloat(my.value) || 0
    if (h > 1.8 && h < 12) l.wallHeight = h
    if (t >= 0 && t < 1) l.slab = t
    if (dx || dy) shiftLevel(l, dx, dy)
    commit(`${l.name} settings`)
  }
  let liveT = 0
  editor.onHint = (t) => status(t)
  editor.onChange = (k, label) => {
    if (k === 'commit') return commit(label)
    editor.render()
    if (liveT) return
    liveT = window.setTimeout(() => { liveT = 0; rooms = findRooms(roomPlan()); editor.setProject(P(), rooms) }, 90)
  }
  editor.onSelect = () => renderPanel()
  editor.onPickEntrance = (wallId, openingId) => {
    P().entrance = { wallId, openingId }
    commit('Set entrance')
    status('Main entrance set.', { strong: 'Entrance:' })
  }

  // ------------------------------------------------------------------ persistence (this browser only)
  // Autosave goes to IndexedDB (no 5 MB ceiling). Edits commit on release, not
  // per frame, so each commit saves straight away; a commit made while a save
  // is still running is folded into one more save when it finishes.
  let saving = false
  let again = false
  let saveWarned = false
  function persist() {
    if (!P().underlay.image || isDemo) return
    if (saving) { again = true; return }
    saving = true
    storage.save(P(), Math.min(Math.max(step, 3), 7)).then(
      () => { saveWarned = false; $('saveWarn').hidden = true },
      (e: Error) => {
        if (saveWarned) return
        saveWarned = true
        $('saveWarnText').textContent = `Autosave failed: ${e.message}. Save a copy to keep this plan.`
        $('saveWarn').hidden = false
      }).finally(() => {
        saving = false
        if (again) { again = false; persist() }
      })
  }

  $('saveWarnClose').onclick = () => { $('saveWarn').hidden = true }
  $('saveWarnCopy').onclick = () => void saveProjectFile()
  let resumable: storage.Saved | null = null
  void storage.load().then((d) => { resumable = d; $('resume').hidden = !d })
  $('resume').onclick = () => {
    const d = resumable
    if (!d) return
    isDemo = false
    ps.load(d.project)
    stages = []
    resetHistory()
    reached = 7
    refresh()
    editor.setProject(P(), rooms, true)
    goStep(d.step || 3)
  }

  // ------------------------------------------------------------------ step 1: upload
  const drop = $('dropzone')
  $('file').onchange = (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]
    ;(e.target as HTMLInputElement).value = ''
    if (f) void openPlan(f)
  }
  let depth = 0
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; drop.classList.add('over') } })
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('over') })
  window.addEventListener('dragover', (e) => e.preventDefault())
  window.addEventListener('drop', (e) => {
    e.preventDefault()
    depth = 0
    drop.classList.remove('over')
    const f = e.dataTransfer?.files?.[0]
    if (f && !analysing) void openPlan(f)
  })
  $('demo').onclick = () => void loadDemo()
  // the demo buildings: cards on the start screen, each opening straight into 3D
  const ICONS: Record<string, string> = {
    villa: '<path d="M22 64V30h76v34M14 31 60 10l46 21"/><path d="M30 40h12v8H30zM52 40h12v8H52zM76 40h12v8H76zM30 52h12v12M60 52h28v8H60z"/>',
    flats: '<path d="M34 64V6h52v58"/><path d="M42 14h10v7H42zM68 14h10v7H68zM42 27h10v7H42zM68 27h10v7H68zM42 40h10v7H42zM68 40h10v7H68zM55 53h10v11H55z"/>',
    mansion: '<path d="M6 64V28h108v36M2 29 30 14h60l28 15"/><path d="M14 36h28v26H14zM50 36h10v10H50zM68 36h10v10H68zM86 36h20v10H86zM54 52h12v12M86 52h20v8H86z"/>',
    townhouse: '<path d="M44 64V16h32v48M40 17 60 3l20 14"/><path d="M50 24h20v8H50zM50 38h20v8H50zM48 52h12v12M64 52h8v6h-8z"/>',
    bungalow: '<path d="M6 64V38h108v26M6 38h108"/><path d="M50 38V24h30v14M46 24h38M56 18v6M74 18v6M16 46h22v8H16zM88 46h18v8H88zM60 50h12v14"/>',
  }
  const demoRow = $('demoRow')
  for (const d of DEMOS) {
    const f = demoFacts(d)
    const b = el('button', 'demo-card') as HTMLButtonElement
    b.type = 'button'
    b.dataset.demo = d.id
    b.innerHTML = `<svg viewBox="0 0 120 68" aria-hidden="true">${ICONS[d.id] ?? ''}</svg>`
    const t = el('span', 'demo-text')
    t.append(el('small', '', `${d.kind} · ${finishOf(d.finish).name}`), el('b', '', d.name), el('span', '', `${f.floors} floors · ${f.area} m²`))
    b.title = d.blurb
    b.append(t)
    b.onclick = () => openDemo(d.id)
    demoRow.append(b)
  }
  function openDemo(id: string) {
    const d = demoById(id)
    if (!d) return
    isDemo = true
    ps.load(demoProject(d))
    stages = []
    resetHistory()
    reached = 8
    showUpTo = undefined
    refresh()
    editor.setProject(P(), rooms, true)
    goStep(8)
    status(d.blurb, { strong: d.name })
    // the show: a moment to see the building whole, then it cuts open
    window.setTimeout(() => {
      if (step !== 8 || !viewer || P().name !== d.name) return
      ;($('tCut') as HTMLInputElement).checked = true
      viewer.setCutaway(true)
    }, 1600)
  }
  $('openJson').onchange = async (e) => {
    const input = e.target as HTMLInputElement
    const f = input.files?.[0]
    input.value = ''
    if (!f) return
    try {
      const p = readProject(JSON.parse(await f.text()))
      if (!p.underlay.image && !p.levels.some((l) => l.walls.length)) throw new Error('bad')
      isDemo = false
      ps.load(p)
      stages = []
      resetHistory()
      reached = 7
      refresh()
      editor.setProject(P(), rooms, true)
      goStep(3)
      status('Project opened. Step through to check it, or jump to the 3D model.', { strong: P().name })
    } catch {
      alertBox('That isn’t a Ramani 3D project file.')
    }
  }
  function alertBox(msg: string) {
    const m = el('div', 'modal')
    const c = el('div', 'sheet-card')
    const row = el('div', 'row')
    const ok = el('button', 'btn-red', 'OK')
    ok.onclick = () => m.remove()
    row.append(ok)
    c.append(el('p', '', msg), row)
    m.append(c)
    document.body.append(m)
    ok.focus()
  }

  async function loadDemo() {
    const s = drawSamplePlan()
    isDemo = true
    await autoBuild(s.canvas, { ...emptyPlanPx(), name: 'Demo house', image: s.canvas.toDataURL('image/png'), imgW: s.canvas.width, imgH: s.canvas.height, scale: s.scale, scaleNote: 'From the 14.00 m dimension on the drawing', labels: s.labels })
  }

  async function openPlan(file: File) {
    isDemo = false
    try {
      const pl = await loadPlanFile(file)
      const img = await loadImage(pl.dataUrl)
      await autoBuild(img, { ...emptyPlanPx(), name: pl.name || file.name.replace(/\.[^.]+$/, '') || 'Plan', image: pl.dataUrl, imgW: pl.w, imgH: pl.h }, pl.pages, pl.texts)
    } catch (e) {
      goStep(1)
      alertBox(`That file couldn’t be opened. ${(e as Error)?.message ?? ''}`)
    }
  }

  // ------------------------------------------------------------------ step 2: analyse ("learn the plan")
  /**
   * Read the plan, check the reading against the drawing up to 3 times with Claude,
   * keep the best, and reveal the finished 3D model behind a build screen of at least 20 s.
   */
  async function autoBuild(src: HTMLCanvasElement | HTMLImageElement, base: PlanPx, pages?: number, texts?: TextBox[]) {
    analysing = true
    reached = 2
    // plan reading works on the drawing's pixels; the result becomes a metre model once, below
    let px: PlanPx = { ...base, walls: [], entrance: null }
    ps.load(fromPx(px))
    rooms = []
    const t0 = performance.now()
    const loader = new Loader(px.image!, px.imgW, px.imgH, 20000)
    const ctl = new AbortController()
    loader.onStop = () => { ctl.abort(); aiCtl?.abort() }
    const mode = await aiMode()
    const wantAi = !isDemo && !!mode && ($('useAi') as HTMLInputElement).checked
    try {
      // inside claude.ai the viewer's own Claude reads names and a dimension; the checks need the server
      if (wantAi && mode === 'sample') {
        loader.stage('Claude is reading room names and dimensions')
        await claudeRead(false).catch(() => null)
        px = toPx(P())
      }
      const res = await runPipeline(src, px, { ai: wantAi && mode === 'server', demo: isDemo, texts }, {
        stage: (t) => loader.stage(t),
        attempts: (l) => loader.attempts(l),
        candidate: (p, sc) => loader.candidate(p, sc),
      }, ctl.signal)
      ps.load(fromPx(res.project))
      lastMatch = { score: res.match.score, best: res.best.label, tries: res.attempts.filter((a) => a.state === 'done').length }
      stages = [
        { id: 'read', label: 'Reading the drawing', state: 'done', detail: `${P().underlay.w} × ${P().underlay.h} px${pages && pages > 1 ? ` · page 1 of ${pages}` : ''}` },
        ...res.attempts.map((a): Stage => ({
          id: a.key,
          label: a.label + (a.best ? ' · used' : ''),
          state: a.state === 'done' ? 'done' : 'skip',
          detail: [a.score != null ? `${Math.round(a.score * 100)}% match` : '', a.note ?? ''].filter(Boolean).join(' · '),
        })),
        { id: 'scale', label: 'Scale', state: 'done', detail: `1 m = ${fmt(1 / P().underlay.mPerPx, 1)} px · ${res.scaleFrom === 'drawing' ? 'from the drawing' : res.scaleFrom === 'claude' ? 'from a dimension Claude read' : res.scaleFrom === 'text' ? res.scaleNote.replace(/^Read /, '').replace(/ — check it$/, '') : 'estimated from wall thickness, please check'}` },
      ]
      if (res.notes) stages.push({ id: 'notes', label: 'Claude’s note', state: 'done', detail: res.notes })
    } catch (e) {
      console.error(e)
      lastMatch = null
      stages = [{ id: 'read', label: 'Reading the drawing', state: 'skip', detail: 'Something went wrong — you can trace the walls in step 4' }]
    } finally {
      analysing = false
      rooms = findRooms(roomPlan())
      doorsOut = exteriorDoors(roomPlan())
      reached = 7
      resetHistory()
      refresh()
      editor.setProject(P(), rooms, true)
      persist()
    }
    // build the model behind the screen, then open it up
    if (lv().walls.length) {
      goStep(8)
      const ops = lv().walls.flatMap((w) => w.openings)
      await loader.finish([
        `Raising ${lv().walls.length} walls to ${fmt(lv().wallHeight, 1)} m`,
        `Cutting ${ops.filter((o) => o.kind === 'door').length} doors and ${ops.filter((o) => o.kind === 'window').length} windows`,
        `Laying floors in ${rooms.length} rooms`,
        'Furnishing the rooms',
        P().entrance ? 'Marking the main entrance' : 'Lighting the showroom',
      ])
      await loader.reveal()
      const m = lastMatch
      status(m
        ? `${Math.round(m.score * 100)}% match with your drawing · best of ${m.tries} reading${m.tries === 1 ? '' : 's'} (${m.best.replace(/ ·.*$/, '').toLowerCase()}). Use Edit plan to fix anything.`
        : 'Use Edit plan to fix anything.', { strong: `Built in ${fmt((performance.now() - t0) / 1000, 0)} s.` })
    } else {
      await loader.finish()
      await loader.reveal()
      goStep(4)
      status('No walls could be read from this drawing. Trace them with the Wall tool.', { warn: true })
    }
  }

  const sideOf = (v: { x: number; y: number }) => (Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? 'east' : 'west') : v.y > 0 ? 'south' : 'north')

  let aiCtl: AbortController | null = null
  async function claudeRead(wantWalls: boolean) {
    aiCtl = new AbortController()
    try {
      // Claude reads the drawing: work in its pixels, then bring the result back to metres
      const px = toPx(P())
      const blob = await dataUrlToBlob(px.image!)
      const res = await readPlanWithClaude(blob, px.imgW, px.imgH, wantWalls, aiCtl.signal)
      const W = px.imgW, H = px.imgH
      const parts: string[] = []
      let dimension = false
      if (res.dimension) {
        const d = Math.hypot((res.dimension.x2 - res.dimension.x1) * W, (res.dimension.y2 - res.dimension.y1) * H)
        if (d > 20) {
          px.scale = res.dimension.metres / d
          px.scaleNote = `Claude read a ${fmt(res.dimension.metres)} m dimension — check it`
          parts.push(`a ${fmt(res.dimension.metres)} m dimension`)
          dimension = true
        }
      }
      if (res.rooms.length) {
        px.labels = res.rooms.map((r) => ({ id: uid('l'), name: r.name, type: r.type, p: { x: r.x * W, y: r.y * H } }))
        parts.push(`${res.rooms.length} room names`)
      }
      if (wantWalls && res.walls.length) {
        px.walls = res.walls.map((q) => ({ id: uid('w'), a: { x: q.x1 * W, y: q.y1 * H }, b: { x: q.x2 * W, y: q.y2 * H }, t: DEFAULTS.wallT / px.scale, openings: [] }))
        parts.push(`${res.walls.length} rough walls`)
      }
      const read = fromPx(px)
      const cur = ps.project
      cur.underlay = read.underlay
      level(cur).walls = level(read).walls
      level(cur).labels = level(read).labels
      rooms = findRooms(roomPlan())
      editor.setProject(P(), rooms)
      return { dimension, summary: parts.length ? `Read ${parts.join(' and ')}${res.notes ? ` · ${res.notes}` : ''}` : '' }
    } finally {
      aiCtl = null
    }
  }

  // ------------------------------------------------------------------ panel
  function fig(label: string, value: string) {
    const d = el('div', 'fig')
    d.append(el('small', '', label), el('b', '', value))
    return d
  }
  function renderPanel() {
    const body = $('stepBody')
    body.replaceChildren()
    const ops = lv().walls.flatMap((w) => w.openings)
    const doors = ops.filter((o) => o.kind === 'door').length, wins = ops.filter((o) => o.kind === 'window').length
    const area = rooms.reduce((a, r) => a + r.area, 0)
    switch (step) {
      case 2: {
        const ul = el('ul', 'checks')
        for (const s of stages) {
          const li = el('li', s.state)
          const dot = el('i', 'dot')
          const t = el('div')
          t.append(el('b', '', s.label))
          if (s.detail) t.append(el('span', '', s.detail))
          li.append(dot, t)
          ul.append(li)
        }
        body.append(ul)
        if (!analysing && stages.length) {
          const figs = el('div', 'figs')
          figs.append(fig('Walls', String(lv().walls.length)), fig('Doors · windows', `${doors} · ${wins}`), fig('Rooms', String(rooms.length)))
          body.append(figs)
        }
        if (analysing && aiCtl) {
          const b = el('button', 'btn-line sm', 'Skip the Claude reading')
          b.onclick = () => aiCtl?.abort()
          body.append(b)
        }
        break
      }
      case 3: {
        const r = el('div', 'big-read')
        r.append(el('small', '', 'Scale'), el('b', '', `1 m = ${fmt(1 / P().underlay.mPerPx, 1)} px`), el('span', '', P().underlay.note))
        body.append(r)
        const big = rooms[0]
        if (big) {
          const p = el('p', 'hint')
          p.append('Sanity check: the largest room, ', el('b', '', big.name), `, measures ${fmt(big.bbox.x1 - big.bbox.x0, 1)} × ${fmt(big.bbox.y1 - big.bbox.y0, 1)} m, and the whole plan has ${fmt(area, 0)} m² of floor. If that looks wrong, measure a known length.`)
          body.append(p)
        }
        const act = el('div', 'actions')
        const m = el('button', 'btn-red sm', 'Measure a known length')
        m.onclick = () => selectTool('scale')
        act.append(m)
        if (aiReady && !isDemo) {
          const c = el('button', 'btn-line sm', 'Ask Claude to read a dimension')
          c.onclick = async () => {
            c.disabled = true
            status('Claude is reading the drawing…')
            try {
              const r2 = await claudeRead(false)
              commit()
              status(r2.dimension ? 'Scale updated from the drawing. Check it.' : 'Claude couldn’t read a dimension. Measure one instead.', { warn: !r2.dimension })
            } catch (e) { status(aiErrorText((e as { code?: string })?.code), { warn: true }) }
          }
          act.append(c)
        }
        body.append(act)
        body.append(el('p', 'hint', 'Tip: an overall dimension along the outside of the building gives the most accurate scale.'))
        break
      }
      case 4: {
        const figs = el('div', 'figs')
        const total = lv().walls.reduce((a, w) => a + len(w), 0)
        figs.append(fig('Walls', String(lv().walls.length)), fig('Wall length', `${fmt(total, 0)} m`), fig('Closed rooms', String(rooms.length)))
        body.append(figs)
        const p = el('p', 'hint')
        p.append(el('b', '', 'Missing wall? '), 'Choose Draw wall and drag along it. ', el('b', '', 'Extra wall? '), 'Select it and press Delete. ', el('b', '', 'Gap in a wall? '), 'Drag a wall end onto the next wall so the room closes.')
        body.append(p)
        const row = el('div', 'sens-row')
        const lab = el('label', 'sens-row', 'Sensitivity ')
        const rng = document.createElement('input')
        rng.type = 'range'; rng.min = '0.6'; rng.max = '1.5'; rng.step = '0.05'; rng.value = String(sens)
        lab.append(rng)
        const again = el('button', 'btn-line sm', 'Detect again')
        again.onclick = async () => {
          sens = parseFloat(rng.value)
          const { detectWalls } = await import('./detect')
          const img = await loadImage(P().underlay.image!)
          lv().walls = wallsToMetres(detectWalls(img, { sensitivity: sens, style: 'auto' }).walls, P().underlay.mPerPx)
          editor.sel = null
          commit('Detect walls again')
          status('Walls detected again. Undo brings your edits back.', { strong: 'Done:' })
        }
        row.append(lab, again)
        // reading walls again needs a drawing (the demo buildings have none)
        if (P().underlay.image) body.append(row)
        break
      }
      case 5: {
        const figs = el('div', 'figs')
        figs.append(fig('Doors', String(doors)), fig('Windows', String(wins)), fig('Outside doors', String(doorsOut.length)))
        body.append(figs)
        const p = el('p', 'hint')
        p.append('Click a door or window to change its type or width, or drag it along its wall. Use ', el('b', '', 'Add door'), ' and ', el('b', '', 'Add window'), ' and click on a wall for anything that was missed.')
        body.append(p)
        break
      }
      case 6: {
        const list = el('div', 'cards')
        if (!rooms.length) body.append(el('p', 'hint', 'No closed rooms yet. Go back to Walls and close the gaps.'))
        for (const r of rooms) {
          const c = el('div', 'card')
          c.style.setProperty('--c', roomColor(r.type))
          if (editor.sel?.kind === 'room' && editor.sel.id === r.id) c.classList.add('on')
          const top = el('div', 'top')
          top.append(el('b', '', r.name), el('em', '', `${fmt(r.area, 1)} m²`))
          const row = el('div', 'row')
          const name = document.createElement('input')
          name.type = 'text'
          name.value = r.name
          name.maxLength = 40
          name.setAttribute('aria-label', 'Room name')
          name.onchange = () => { labelFor(r).name = name.value.trim() || 'Room'; commit() }
          const type = typeSelect(r.type, (t) => { labelFor(r).type = t; commit() })
          type.setAttribute('aria-label', 'Room type')
          row.append(name, type)
          // a room can have its own finish; the house's is the default
          const fin = document.createElement('select')
          fin.className = 'fin-sel'
          fin.setAttribute('aria-label', 'Room finish')
          fin.append(new Option(`House finish (${finishOf(P().finish).name})`, ''), ...FINISHES.map((f) => new Option(f.name, f.id)))
          fin.value = lv().labels.find((l) => l.id === r.labelId)?.finish ?? ''
          fin.onchange = () => { const l = labelFor(r); if (fin.value) l.finish = fin.value as FinishId; else delete l.finish; commit('Room finish') }
          // and its own floor
          const fl = document.createElement('select')
          fl.className = 'fin-sel'
          fl.setAttribute('aria-label', 'Room floor')
          fl.append(new Option('Floor: as the house', ''), ...FLOOR_MATS.map((m) => new Option(`Floor: ${m.name}`, m.id)))
          fl.value = lv().labels.find((l) => l.id === r.labelId)?.floor ?? ''
          fl.onchange = () => { const l = labelFor(r); if (fl.value) l.floor = fl.value as FloorMat; else delete l.floor; commit('Room floor') }
          c.append(top, row, fin, fl)
          c.onclick = (e) => { if ((e.target as HTMLElement).closest('input,select')) return; editor.select({ kind: 'room', id: r.id }) }
          list.append(c)
        }
        body.append(list)
        const unnamed = rooms.filter((r) => !r.labelId).length
        if (unnamed) body.append(el('p', 'hint', `${unnamed} space${unnamed > 1 ? 's have' : ' has'} no name yet. Name them here, or use Name a space on the plan.`))
        break
      }
      case 7: {
        if (!doorsOut.length) {
          body.append(el('p', 'hint', 'No door on an outside wall was found, so there’s nothing to pick. Add a door on an outside wall, or build without an entrance.'))
          const b = el('button', 'btn-line sm', 'Go to doors & windows')
          b.onclick = () => goStep(5)
          body.append(b)
        }
        const list = el('div', 'cards')
        doorsOut.forEach((d, i) => {
          const c = el('button', 'card choice')
          ;(c as HTMLButtonElement).type = 'button'
          if (P().entrance?.openingId === d.openingId) c.classList.add('on')
          const t = el('div')
          t.append(el('b', '', `Door ${i + 1} · ${fmt(d.width)} m wide`), el('span', '', `On the ${sideOf(d.out)} side${roomBehind(d) ? `, into the ${roomBehind(d)}` : ''}`))
          c.append(el('i', 'radio'), t)
          c.onclick = () => editor.onPickEntrance(d.wallId, d.openingId)
          list.append(c)
        })
        body.append(list)
        if (doorsOut.length) body.append(el('p', 'hint', 'Click a door on the plan or in the list. The model shows a landing and canopy there, and the walk-through starts outside it.'))
        $('next').textContent = doorsOut.length && !P().entrance ? 'Build without an entrance' : STEPS[7].next
        break
      }
    }
    renderInspector()
  }

  function roomBehind(d: ExteriorDoor) {
    const q = { x: d.c.x - d.out.x * 0.6, y: d.c.y - d.out.y * 0.6 }
    const r = roomAt(rooms, q)
    return r?.name.toLowerCase() ?? ''
  }

  function labelFor(r: Room) {
    let l = lv().labels.find((x) => x.id === r.labelId)
    if (!l) { l = { id: uid('l'), p: { ...r.centroid }, name: r.name, type: r.type }; lv().labels.push(l) }
    return l
  }
  function choice<T extends string>(opts: [T, string][], v: T, onSet: (t: T) => void) {
    const s2 = document.createElement('select')
    s2.append(...opts.map(([id, label]) => new Option(label, id)))
    s2.value = v
    s2.onchange = () => onSet(s2.value as T)
    return s2
  }
  const railSelect = (v: Railing, onSet: (r: Railing) => void) => choice<Railing>([['steel', 'Black steel bars'], ['glass', 'Glass'], ['none', 'None']], v, onSet)
  function typeSelect(v: RoomType, onSet: (t: RoomType) => void) {
    const s = document.createElement('select')
    for (const t of ROOM_TYPES) { const o = document.createElement('option'); o.value = t.id; o.textContent = t.label; s.append(o) }
    s.value = v
    s.onchange = () => onSet(s.value as RoomType)
    return s
  }
  function numInput(v: number, step_: number, onSet: (n: number) => void) {
    const i = document.createElement('input')
    i.type = 'number'; i.step = String(step_); i.min = '0'; i.inputMode = 'decimal'; i.value = v.toFixed(2)
    i.onchange = () => { const n = parseFloat(i.value); if (n > 0) onSet(n) }
    return i
  }
  const field = (label: string, e: HTMLElement) => { const l = el('label', '', label); l.append(e); return l }
  const kv = (k: string, v: string) => { const d = el('div', 'kv'); d.append(el('span', '', k), el('b', '', v)); return d }
  const del = (label: string, fn: () => void) => { const b = el('button', 'btn-line sm danger', label); b.onclick = fn; return b }
  const title = (t: string, color?: string) => { const h = el('h3'); if (color) { const c = el('i', 'chip'); c.style.background = color; h.append(c) } h.append(t); return h }

  function renderInspector() {
    const box = $('inspect')
    box.replaceChildren()
    const s = editor.sel
    if (!s || step === 2 || step === 3 || step === 7) return
    // phones: picking something opens the sheet enough to show its details
    if (phoneSheet.matches && $('desk').dataset.sheet === 'min') setSheet('half')
    if (s.kind === 'wall') {
      const w = lv().walls.find((x) => x.id === s.id)
      if (!w) return
      // typing a length keeps the first end and moves the second along the wall
      const setLen = (m: number) => {
        const L = len(w), k = m / L
        if (!(k > 0) || !isFinite(k)) return
        w.b = { x: w.a.x + (w.b.x - w.a.x) * k, y: w.a.y + (w.b.y - w.a.y) * k }
        for (const o of w.openings) o.at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, o.at))
        commit()
      }
      const presets = el('div', 'presets')
      for (const p of WALL_THICKNESS) {
        const b = el('button', Math.abs(w.t - p.m) < 0.005 ? 'on' : '', `${Math.round(p.m * 1000) / 10} cm`) as HTMLButtonElement
        b.type = 'button'
        b.onclick = () => { w.t = p.m; commit() }
        presets.append(b)
      }
      const split = el('button', 'btn-line sm', 'Split in half') as HTMLButtonElement
      split.type = 'button'
      split.onclick = () => editor.splitWall(w, len(w) / 2)
      // build-up: what it's made of; choosing one sets the thickness
      const bu = document.createElement('select')
      const cur = wallType(w)
      bu.append(new Option(`Nearest by thickness: ${cur.short}`, ''))
      for (const t of WALL_TYPES) bu.append(new Option(`${t.short} · ${Math.round(thicknessOf(t) * 1000)} mm`, t.id))
      bu.value = w.kind ?? ''
      bu.onchange = () => {
        const t = wallTypeById(bu.value)
        if (t) { w.kind = t.id; w.t = thicknessOf(t) } else delete w.kind
        commit('Wall build-up')
      }
      const layers = el('p', 'buildup', cur.layers.map((l) => `${Math.round(l.t * 1000)} mm ${l.name.replace(/^\d+(\.\d+)? mm /, '').toLowerCase()}`).join(' · '))
      box.append(title('Selected wall'), field('Length (m)', numInput(len(w), 0.05, setLen)), field('Build-up', bu), layers, field('Thickness (m)', numInput(w.t, 0.01, (n) => { w.t = n; commit() })), presets, split, del('Delete wall', deleteSel))
    } else if (s.kind === 'stair') {
      const st = (lv().stairs ?? []).find((x) => x.id === s.id)
      if (!st) return
      const rise = storeyRise(P(), P().active)
      const sh = stairShape(st, rise)
      const up = levelAbove(P(), P().active)
      const kind = document.createElement('select')
      kind.append(new Option('Straight flight', 'straight'), new Option('U-turn with a landing', 'u'))
      kind.value = st.kind
      kind.onchange = () => { st.kind = kind.value as 'straight' | 'u'; commit('Stair type') }
      const btn = (label: string, fn: () => void) => { const b = el('button', 'btn-line sm', label) as HTMLButtonElement; b.type = 'button'; b.onclick = fn; return b }
      const row = el('div', 'presets')
      row.append(
        btn('Turn 90°', () => { st.dir += Math.PI / 2; commit('Turn stair') }),
        btn('Reverse', () => {
          // start from the other end, climbing the other way
          const end = sh.path[sh.path.length - 1]
          if (st.kind === 'straight') { st.x = end.x; st.y = end.y; st.dir += Math.PI }
          else st.turn = (st.turn === -1 ? 1 : -1)
          commit('Reverse stair')
        }),
      )
      if (st.kind === 'u') row.append(btn(st.turn === -1 ? 'Return on the left' : 'Return on the right', () => { st.turn = st.turn === -1 ? 1 : -1; commit('Stair side') }))
      box.append(title('Selected stair'),
        el('p', 'buildup', `${sh.risers} risers of ${Math.round(sh.riser * 1000)} mm, goings of ${Math.round(sh.going * 1000)} mm, ${fmt(sh.length)} m long. ${up !== undefined ? `Climbs ${fmt(rise)} m to the ${P().levels[up].name.toLowerCase()}.` : 'There’s no floor above yet: add one with + Floor and the stair will reach it.'}`),
        field('Type', kind), field('Width (m)', numInput(st.width, 0.05, (n) => { if (n >= 0.6 && n <= 3) { st.width = n; commit('Stair width') } })),
        field('Railing', railSelect(st.rail ?? 'none', (r) => { if (r === 'none') delete st.rail; else st.rail = r; commit('Stair railing') })),
        field('Steps', choice([['solid', 'Solid concrete'], ['open', 'Open timber treads']], st.open ? 'open' : 'solid', (v2) => { if (v2 === 'open') st.open = true; else delete st.open; commit('Stair steps') })),
        row, del('Delete stair', deleteSel))
    } else if (s.kind === 'void') {
      const v = (lv().voids ?? []).find((x) => x.id === s.id)
      if (!v) return
      box.append(title('Selected void'), el('p', 'buildup', `${fmt(v.w)} × ${fmt(v.h)} m open to the floor below, so the room under it is double height. The slab has a hole here, and a railing runs along every side that isn’t against a wall.`),
        field('Width (m)', numInput(v.w, 0.05, (n) => { if (n >= 0.6) { v.w = n; commit('Void size') } })),
        field('Depth (m)', numInput(v.h, 0.05, (n) => { if (n >= 0.6) { v.h = n; commit('Void size') } })),
        field('Railing', railSelect(v.rail ?? 'steel', (r) => { v.rail = r; commit('Void railing') })),
        del('Delete void', deleteSel))
    } else if (s.kind === 'dim') {
      const dl = (lv().dims ?? []).find((x) => x.id === s.id)
      if (!dl) return
      const L = Math.hypot(dl.b.x - dl.a.x, dl.b.y - dl.a.y)
      box.append(title('Selected dimension'), el('p', 'buildup', `${Math.round(L * 1000)} mm, measured between the two points you picked. It appears on the PDF sheets and in the DXF.`),
        field('Distance from the measured points (m)', numInput(Math.abs(dl.off), 0.05, (n) => { dl.off = (Math.sign(dl.off) || 1) * Math.max(0, n); commit('Move dimension') })),
        del('Delete dimension', deleteSel))
    } else if (s.kind === 'opening') {
      const w = lv().walls.find((x) => x.id === s.wallId)
      const o = w?.openings.find((x) => x.id === s.id)
      if (!w || !o) return
      const k = document.createElement('select')
      for (const v of ['door', 'window']) { const op = document.createElement('option'); op.value = v; op.textContent = v === 'door' ? 'Door' : 'Window'; k.append(op) }
      k.value = o.kind
      k.onchange = () => { o.kind = k.value as 'door' | 'window'; commit() }
      const setW = (n: number) => { o.w = Math.min(len(w) - 0.05, n); o.at = Math.max(o.w / 2, Math.min(len(w) - o.w / 2, o.at)); commit() }
      const st = document.createElement('select')
      for (const d of o.kind === 'door' ? DOOR_STYLES : WINDOW_STYLES) st.append(new Option(d.label, d.id))
      st.value = styleOf(o)
      st.onchange = () => { o.style = st.value as DoorStyle | WindowStyle; commit() }
      const widths = el('div', 'presets')
      for (const m of o.kind === 'door' ? DOOR_WIDTHS : WINDOW_WIDTHS) {
        const b = el('button', Math.abs(o.w - m) < 0.02 ? 'on' : '', `${m}`) as HTMLButtonElement
        b.type = 'button'
        b.onclick = () => setW(m)
        widths.append(b)
      }
      // where it sits: the clear gap to the next wall face or opening on each side
      const fs = freeStretch(w, o.at, lv().walls, o.id)
      const names = endNames(w)
      const gapA = o.at - o.w / 2 - fs.lo, gapB = fs.hi - (o.at + o.w / 2)
      const place = (at: number) => { o.at = Math.max(fs.lo + o.w / 2, Math.min(fs.hi - o.w / 2, at)); commit() }
      const gapIn = (v: number, onSet: (n: number) => void) => {
        const i = numInput(Math.max(0, v), 0.05, onSet)
        i.min = '0'
        i.onchange = () => { const n = parseFloat(i.value); if (n >= 0) onSet(n) }
        return i
      }
      const gaps = el('div', 'row2')
      gaps.append(
        field(`Gap ${names.a} (m)`, gapIn(gapA, (n) => place(fs.lo + n + o.w / 2))),
        field(`Gap ${names.b} (m)`, gapIn(gapB, (n) => place(fs.hi - n - o.w / 2))),
      )
      const centre = el('button', 'btn-line sm', 'Centre in its gap') as HTMLButtonElement
      centre.type = 'button'
      centre.disabled = Math.abs(gapA - gapB) < 0.01 || fs.hi - fs.lo < o.w
      centre.onclick = () => place((fs.lo + fs.hi) / 2)
      box.append(title(`Selected ${o.kind}`, o.kind === 'door' ? '#ffd60a' : '#3cc8ff'), field('Kind', k), field('Type', st), field('Width (m)', numInput(o.w, 0.05, setW)), widths, gaps, centre)
      if (o.kind === 'door') {
        const row = el('div', 'row2')
        const fs = el('button', 'btn-line sm', 'Flip swing (X)') as HTMLButtonElement
        fs.type = 'button'
        fs.onclick = () => editor.flipOpening('side')
        const fh = el('button', 'btn-line sm', 'Flip hinge (⇧X)') as HTMLButtonElement
        fh.type = 'button'
        fh.onclick = () => editor.flipOpening('hinge')
        row.append(fs, fh)
        box.append(field('Height (m)', numInput(o.head ?? DEFAULTS.head, 0.05, (n) => { o.head = Math.max(1.8, Math.min(lv().wallHeight - 0.05, n)); commit() })), row)
      } else {
        box.append(
          field('Sill height (m)', numInput(o.sill ?? DEFAULTS.sill, 0.05, (n) => { o.sill = Math.max(0, Math.min((o.head ?? DEFAULTS.head) - 0.3, n)); commit() })),
          field('Head height (m)', numInput(o.head ?? DEFAULTS.head, 0.05, (n) => { o.head = Math.max((o.sill ?? DEFAULTS.sill) + 0.3, Math.min(lv().wallHeight - 0.05, n)); commit() })),
        )
      }
      box.append(del(`Delete ${o.kind}`, deleteSel))
    } else if (s.kind === 'label' && step !== 6) {
      const l = lv().labels.find((x) => x.id === s.id)
      if (!l) return
      box.append(title('Room name', roomColor(l.type)), kv('Name', l.name), del('Remove name', deleteSel))
    } else if (s.kind === 'label') {
      const l = lv().labels.find((x) => x.id === s.id)
      if (!l) return
      const name = document.createElement('input')
      name.type = 'text'; name.value = l.name; name.maxLength = 40
      name.onchange = () => { l.name = name.value.trim() || 'Room'; commit() }
      box.append(title('Name this space', roomColor(l.type)), field('Name', name), field('Type', typeSelect(l.type, (t) => { l.type = t; commit() })), del('Remove name', deleteSel))
      requestAnimationFrame(() => { name.focus(); name.select() })
    }
  }

  function deleteSel() {
    const s = editor.sel
    if (!s) return
    const l = lv()
    if (s.kind === 'wall') l.walls = l.walls.filter((w) => w.id !== s.id)
    else if (s.kind === 'opening') { const w = l.walls.find((x) => x.id === s.wallId); if (w) w.openings = w.openings.filter((o) => o.id !== s.id) }
    else if (s.kind === 'label') l.labels = l.labels.filter((x) => x.id !== s.id)
    else if (s.kind === 'dim') l.dims = (l.dims ?? []).filter((x) => x.id !== s.id)
    else if (s.kind === 'stair') l.stairs = (l.stairs ?? []).filter((x) => x.id !== s.id)
    else if (s.kind === 'void') l.voids = (l.voids ?? []).filter((x) => x.id !== s.id)
    else return
    editor.sel = null
    commit(s.kind === 'wall' ? 'Delete wall' : s.kind === 'opening' ? 'Delete opening' : s.kind === 'dim' ? 'Delete dimension' : s.kind === 'stair' ? 'Delete stair' : s.kind === 'void' ? 'Delete void' : 'Remove name')
  }

  // scale picked on the plan
  editor.onScalePicked = (px) => {
    const m = el('div', 'modal')
    const f = el('form', 'sheet-card')
    const inp = document.createElement('input')
    inp.type = 'number'; inp.step = '0.01'; inp.min = '0.1'; inp.inputMode = 'decimal'
    inp.value = (px * P().underlay.mPerPx).toFixed(2)
    inp.setAttribute('aria-label', 'Length in metres')
    const row = el('div', 'row')
    const cancel = el('button', 'btn-line sm', 'Cancel') as HTMLButtonElement
    cancel.type = 'button'
    const ok = el('button', 'btn-red sm', 'Set scale') as HTMLButtonElement
    ok.type = 'submit'
    row.append(cancel, ok)
    f.append(el('h2', '', 'How long is that line?'), el('p', 'mute', 'Type the real length of the line you picked, in metres.'), inp, row)
    m.append(f)
    document.body.append(m)
    inp.focus(); inp.select()
    const close = () => m.remove()
    cancel.onclick = close
    m.onclick = (e) => { if (e.target === m) close() }
    f.onsubmit = (e) => {
      e.preventDefault()
      const v = parseFloat(inp.value)
      if (!(v > 0)) return
      // the plan stretches with the drawing (see model.rescale)
      rescale(P(), v / px, `Measured: a ${fmt(v)} m length on the drawing`)
      close()
      commit('Set scale')
      status('Room sizes and the model are now to scale.', { strong: 'Scale set.' })
    }
  }

  // ------------------------------------------------------------------ plan controls
  $('undo').onclick = undo
  $('redo').onclick = redo
  $('fit').onclick = () => { editor.fit(); editor.render() }
  $('zin').onclick = () => { editor.zoomBy(1.25); editor.render() }
  $('zout').onclick = () => { editor.zoomBy(0.8); editor.render() }
  $('opacity').oninput = (e) => editor.setPlanOpacity(parseFloat((e.target as HTMLInputElement).value))

  // ------------------------------------------------------------------ environment (surroundings)
  const buildingRect = (): Rect | null => wallBounds(lv().walls)
  const keepRect = (): Rect | null => { const b = buildingRect(); return b && { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 } }
  /** the main door and its outward direction, for laying out the street side */
  const entryOf = (): Entry | null => {
    const d = doorsOut.find((x) => x.openingId === P().entrance?.openingId) ?? doorsOut[0]
    return d ? { x: d.c.x, y: d.c.y, out: d.out } : null
  }
  /** an environment change: undoable, saved, and only the surroundings are rebuilt */
  function commitEnv(label: string) {
    if (!commitQuiet(label)) return
    viewer?.setEnvironment(P().environment)
    ;($('tEnv') as HTMLInputElement).checked = !!P().environment?.settings.visible
  }
  function commitQuiet(label: string) {
    const ok = ps.commit(label)
    if (ok) persist()
    return ok
  }
  /** first use: the default neighbourhood (tropical suits Tanzanian plots), fully editable */
  async function ensureEnvironment() {
    if (P().environment) return true
    const b = buildingRect()
    if (!b) return false
    const { buildPreset } = await import('./env/presets')
    P().environment = buildPreset('tropical', b, entryOf(), keepRect())
    commitEnv('Add surroundings')
    return true
  }
  let envOpen = false
  async function openEnvStudio() {
    if (!viewer || envOpen) return
    if (!(await ensureEnvironment())) { status('Draw some walls first: the surroundings are laid out around the building.'); return }
    const e = P().environment!
    if (!e.settings.visible) { e.settings.visible = true; commitEnv('Show surroundings') }
    envOpen = true
    $('studio').classList.add('env-mode')
    const host = $('envStudio')
    host.hidden = false
    const { mountStudio } = await import('./env/ui/mount')
    mountStudio(host, {
      store: ps.store,
      project: P,
      viewer: () => viewer,
      building: buildingRect,
      keep: keepRect,
      entry: entryOf,
      commit: commitEnv,
      live: () => viewer?.setEnvironment(P().environment),
      undo: () => { const l = ps.undo(); afterHistory('Undone', l); return l },
      redo: () => { const l = ps.redo(); afterHistory('Redone', l); return l },
      canUndo: () => ps.canUndo,
      canRedo: () => ps.canRedo,
      close: closeEnvStudio,
      floors: () => levelsByHeight(P()).filter((i) => P().levels[i].walls.length).map((i) => ({ index: i, name: P().levels[i].name, elevation: P().levels[i].elevation })),
      showFloor: (i) => { showUpTo = i; buildModel(false) },
    })
  }
  function closeEnvStudio() {
    if (!envOpen) return
    envOpen = false
    if (viewer) viewer.placeHeight = null
    $('studio').classList.remove('env-mode')
    $('envStudio').hidden = true
    void import('./env/ui/mount').then((m) => m.unmountStudio())
  }

  // ------------------------------------------------------------------ step 8: studio
  let hudWired = false
  function buildModel(frame: boolean) {
    if (!viewer) return
    const d = doorsOut.find((x) => x.openingId === P().entrance?.openingId)
    if (showUpTo !== undefined && !P().levels[showUpTo]) showUpTo = undefined
    viewer.build(P(), rooms, { ...opts, roof: P().roof.style, roofOpts: { pitch: P().roof.pitch, overhang: P().roof.overhang }, entrance: d ? { wallId: d.wallId, openingId: d.openingId, out: d.out } : null, upTo: showUpTo }, frame)
    // the floor picker in the 3D view: all floors, or up to one of them (to look inside)
    const order = levelsByHeight(P()).filter((i) => P().levels[i].walls.length)
    $('floorShowWrap').hidden = order.length < 2
    const fs = $('floorShow') as HTMLSelectElement
    fs.replaceChildren(new Option('All floors', 'all'), ...order.map((i, k) => new Option(k === 0 ? `${P().levels[i].name} only` : `Up to the ${P().levels[i].name.toLowerCase()}`, String(i))))
    fs.value = showUpTo === undefined ? 'all' : String(showUpTo)
    viewer.setEnvironment(P().environment)
    ;($('tEnv') as HTMLInputElement).checked = !!P().environment?.settings.visible
    // totals over every floor
    const all = P().levels.map((l) => (l === lv() ? rooms : findRooms(planOfLevel(l, underlayOf(P(), l)))))
    const ops = P().levels.flatMap((l) => l.walls.flatMap((w) => w.openings))
    const nf = P().levels.filter((l) => l.walls.length).length
    $('projTitle').textContent = P().name
    $('projStats').textContent = `${nf > 1 ? `${nf} floors · ` : ''}${fmt(all.flat().reduce((a, r) => a + r.area, 0), 0)} m² · ${all.flat().length} rooms · ${ops.filter((o) => o.kind === 'door').length} doors · ${ops.filter((o) => o.kind === 'window').length} windows`
    showTele(all.flat().reduce((a, r) => a + r.area, 0), Math.max(1, nf), all.flat().length)
  }
  /** the figures panel in the 3D view (wide screens only): area, floors, rooms and the cost estimate */
  let teleTimer = 0
  const teleWide = matchMedia('(min-width: 1101px) and (min-height: 641px)')
  function showTele(area: number, floors: number, rooms: number) {
    const dl = $('hudTele')
    const row = (label: string, value: string, unit = '', cls = '') => {
      const d = document.createElement('div'); if (cls) d.className = cls
      const dt = document.createElement('dt'); dt.textContent = label
      const dd = document.createElement('dd'); dd.textContent = value
      if (unit) { const u = document.createElement('small'); u.textContent = unit; dd.append(u) }
      d.append(dt, dd); return d
    }
    if (!area) { dl.replaceChildren(); return }
    dl.replaceChildren(row('Floor area', fmt(area, 0), 'm²'), row('Floors', String(floors)), row('Rooms', String(rooms)))
    clearTimeout(teleTimer)
    if (!teleWide.matches) return
    teleTimer = window.setTimeout(async () => {
      try {
        const { buildBoq } = await import('./boq/boq')
        const b = buildBoq(P(), P().boq)
        if (b.total > 0 && dl.isConnected) dl.append(row('Estimate', (b.total / 1e6).toFixed(b.total < 1e8 ? 1 : 0), 'M TZS', 'tele-cost'))
      } catch { /* the estimate is a nicety here; the Cost panel shows any problem */ }
    }, 400)
  }
  /** keep the person informed if the browser drops the 3D context, and recover */
  let lostTimer = 0
  function watchContext(v: Viewer) {
    v.onContextLost = () => {
      status('The browser paused the 3D view (graphics reset). Restoring it…', { warn: true, strong: '3D paused.' })
      clearTimeout(lostTimer)
      lostTimer = window.setTimeout(() => {
        if (viewer !== v || !v.lost) return
        status('The 3D view didn’t come back by itself.', { warn: true, strong: '3D paused.', actions: [{ label: 'Restart 3D view', fn: restartViewer }] })
      }, 4000)
    }
    v.onContextRestored = () => {
      clearTimeout(lostTimer)
      if (viewer !== v) return
      buildModel(false)
      status('3D view restored. Your plan was not affected.', { strong: 'Back:' })
    }
  }
  function restartViewer() {
    viewer?.dispose()
    viewer = null
    hudWired = false
    if (step === 8) openStudio()
  }

  function openStudio() {
    if (!viewer) {
      try {
        viewer = new Viewer($('model'))
        watchContext(viewer)
      } catch (e) {
        console.error(e)
        alertBox('The 3D view couldn’t start on this device. Try another browser, or close other tabs using 3D.')
        goStep(7)
        return
      }
    }
    if (!hudWired) wireHud()
    syncRoofHud()
    syncHeight()
    rooms = findRooms(roomPlan())
    refreshCandidates()
    requestAnimationFrame(() => { viewer!.resize(); buildModel(true) })
    status(P().entrance ? 'Press Walk in to start at the front door.' : 'Press Walk in to explore inside.')
  }
  /** the wall-height picker shows this floor's height, adding it to the list if it isn't there */
  function syncHeight() {
    const sel = $('height') as HTMLSelectElement
    const h = lv().wallHeight
    let o = [...sel.options].find((x) => Math.abs(parseFloat(x.value) - h) < 0.001)
    if (!o) { o = new Option(String(h)); sel.append(o) }
    sel.value = o.value
  }
  /** the roof controls show what the project has; pitch only for sloping roofs */
  function syncRoofHud() {
    ;($('finish') as HTMLSelectElement).value = P().finish ?? 'classic'
    palPanel?.render()
    syncHeight()
    const r = P().roof
    ;($('roof') as HTMLSelectElement).value = r.style
    $('pitchWrap').hidden = r.style === 'none' || r.style === 'flat'
    $('ohWrap').hidden = r.style === 'none' || r.style === 'flat'
    ;($('roofPitch') as HTMLSelectElement).value = r.pitch === undefined ? '' : String(r.pitch)
    ;($('roofOh') as HTMLSelectElement).value = String(r.overhang ?? 0.45)
  }
  function wireHud() {
    hudWired = true
    const v = viewer!
    const coarse = matchMedia('(pointer: coarse)').matches
    v.onModeChange = (m) => {
      // inside, the building is whole again
      if (m === 'walk' && v.cutaway) { v.setCutaway(false, false); ($('tCut') as HTMLInputElement).checked = false }
      $('orbit').classList.toggle('on', m === 'orbit')
      $('walk').classList.toggle('on', m === 'walk')
      $('walkHint').hidden = m !== 'walk' || coarse
      $('pad').hidden = m !== 'walk' || !(coarse || innerWidth < 860)
    }
    $('orbit').onclick = () => v.setMode('orbit')
    $('walk').onclick = () => v.setMode('walk')
    for (const b of document.querySelectorAll<HTMLButtonElement>('#pad [data-k]')) {
      const k = b.dataset.k as keyof typeof v.walkInput
      const on = (e: PointerEvent) => { e.preventDefault(); if (viewer) viewer.walkInput[k] = 1 }
      const off = () => { if (viewer) viewer.walkInput[k] = 0 }
      b.addEventListener('pointerdown', on)
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, off)
    }
    $('floorShow').onchange = (e) => { const v2 = (e.target as HTMLSelectElement).value; showUpTo = v2 === 'all' ? undefined : Number(v2); buildModel(false) }
    const toggles: [string, 'furniture' | 'labels' | 'underlay'][] = [['tFurn', 'furniture'], ['tLabels', 'labels'], ['tUnder', 'underlay']]
    for (const [id, key] of toggles) $(id).onchange = (e) => { opts[key] = (e.target as HTMLInputElement).checked; buildModel(false) }
    $('tTurn').onchange = (e) => { v.turntable = (e.target as HTMLInputElement).checked }
    $('tCut').onchange = (e) => {
      const on = (e.target as HTMLInputElement).checked
      if (on && v.mode === 'walk') v.setMode('orbit')
      v.setCutaway(on)
      status(on ? 'Cut open: the roof lifts off and the walls drop to waist height.' : 'Closing the building up again.')
    }
    const finSel = $('finish') as HTMLSelectElement
    finSel.replaceChildren(...FINISHES.map((f) => new Option(f.name, f.id)))
    finSel.onchange = () => {
      P().finish = finSel.value === 'classic' ? undefined : (finSel.value as FinishId)
      commit(`Finish: ${finishOf(P().finish).name}`)
      status(finishOf(P().finish).blurb, { strong: finishOf(P().finish).name })
    }
    const roofSel = $('roof') as HTMLSelectElement
    roofSel.replaceChildren(...ROOF_STYLES.map((r) => new Option(r.label, r.id)))
    roofSel.onchange = () => {
      // the roof is part of the project: saved, and undoable (pitch and eaves are kept)
      P().roof = { ...P().roof, style: roofSel.value as RoofStyle }
      syncRoofHud()
      commit('Change roof')
      if (P().roof.style !== 'none' && v.mode === 'orbit') status('Roof on. Choose “No roof” to look inside again.')
    }
    $('roofPitch').onchange = (e) => {
      const v2 = (e.target as HTMLSelectElement).value
      P().roof = { ...P().roof, pitch: v2 ? Number(v2) : undefined }
      commit(v2 ? `Roof pitch ${v2}°` : 'Usual roof pitch')
    }
    $('roofOh').onchange = (e) => { P().roof = { ...P().roof, overhang: Number((e.target as HTMLSelectElement).value) }; commit('Roof eaves') }
    $('height').onchange = (e) => { lv().wallHeight = parseFloat((e.target as HTMLSelectElement).value); commit('Wall height') }
    $('editPlan').onclick = () => goStep(7)
    $('envBtn').onclick = () => void openEnvStudio()
    $('tEnv').onchange = async (ev) => {
      const on = (ev.target as HTMLInputElement).checked
      if (on && !(await ensureEnvironment())) { (ev.target as HTMLInputElement).checked = false; return }
      const e = P().environment
      if (e && e.settings.visible !== on) { e.settings.visible = on; commitEnv(on ? 'Show surroundings' : 'Hide surroundings') }
    }
    $('fs').onclick = () => {
      const s = $('studio')
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
      else s.requestFullscreen?.().catch(() => status('Full screen isn’t allowed in this view.'))
    }
    $('snap').onclick = async () => { const b = await v.snapshot(); if (b) said(await saveFile(`${slug()}-3d.png`, b), 'Snapshot') }
    $('glb').onclick = async () => {
      status('Packing the 3D file…')
      try {
        const buf = await v.exportGLB()
        const zip = zipSync({ [`${slug()}.glb`]: new Uint8Array(buf) })
        said(await saveFile(`${slug()}-3d-model.zip`, new Blob([zip], { type: 'application/zip' })), '3D file (.glb inside the zip)')
      } catch { status('The 3D file couldn’t be made.') }
    }
    $('save').onclick = saveProjectFile
    $('drawings').onclick = () => void openDrawings()
    // the control dock folds away to just Orbit / Walk in, and stays as it was left
    const dock = $('dock'), dockBtn = $('dockMin')
    const setDock = (min: boolean) => {
      dock.classList.toggle('min', min)
      dockBtn.setAttribute('aria-expanded', String(!min))
      const label = min ? 'Show the controls' : 'Hide the controls'
      dockBtn.setAttribute('aria-label', label)
      dockBtn.title = label
      try { localStorage.setItem('ramani.dockMin', min ? '1' : '0') } catch { /* private browsing */ }
    }
    try { setDock(localStorage.getItem('ramani.dockMin') === '1') } catch { setDock(false) }
    dockBtn.onclick = () => setDock(!dock.classList.contains('min'))
    // on phones, a swipe on the handle folds or opens it too
    let swipeY: number | null = null
    dockBtn.onpointerdown = (e) => { swipeY = e.clientY }
    dockBtn.onpointerup = (e) => {
      if (swipeY === null) return
      const dy = e.clientY - swipeY
      swipeY = null
      if (Math.abs(dy) > 24) { e.preventDefault(); setDock(dy > 0); dockBtn.dataset.swiped = '1' }
    }
    dockBtn.addEventListener('click', (e) => { if (dockBtn.dataset.swiped) { delete dockBtn.dataset.swiped; e.stopImmediatePropagation() } }, { capture: true })
    $('palette').onclick = () => {
      if (palPanel) { palPanel.close(); return }
      palPanel = new PalettePanel({ project: P, commit: (l) => commit(l), parent: $('studio'), onClose: () => { palPanel = null; $('palette').classList.remove('on'); viewer?.setInset(0, 0) } })
      $('palette').classList.add('on')
      // the model moves into the part of the screen the panel leaves
      const r = palPanel.el.getBoundingClientRect()
      if (innerWidth > 860) viewer?.setInset(innerWidth - r.left + 8, 0)
      else viewer?.setInset(0, innerHeight - r.top)
    }
    $('cost').onclick = async () => {
      const { openCost } = await import('./boq/panel')
      costPanel = openCost({ project: P, commit: (l) => commit(l), save: saveFile, status, slug })
    }
  }

  // ------------------------------------------------------------------ drawings: PDF sheets and DXF
  const drawForm = $('drawForm') as HTMLFormElement
  const dfield = <T extends HTMLInputElement | HTMLSelectElement>(name: string) => drawForm.elements.namedItem(name) as T
  const TEXT_FIELDS = ['project', 'client', 'location', 'drawnBy', 'checkedBy', 'numberPrefix', 'revision'] as const
  async function openDrawings() {
    const { defaultSheetOptions } = await import('./drawing/sheet')
    const o = { ...defaultSheetOptions(P()), ...(P().sheet ?? {}) }
    for (const k of TEXT_FIELDS) dfield<HTMLInputElement>(k).value = String(o[k] ?? '')
    dfield<HTMLSelectElement>('paper').value = o.paper
    dfield<HTMLSelectElement>('scale').value = String(o.scale)
    dfield<HTMLSelectElement>('north').value = String(o.north)
    for (const k of ['dims', 'rooms', 'areas'] as const) dfield<HTMLInputElement>(k).checked = o[k]
    for (const k of ['plans', 'roofPlan', 'elevations', 'sections'] as const) dfield<HTMLInputElement>(k).checked = o[k] !== false
    dfield<HTMLInputElement>('permit').checked = !!o.permit
    // a roof plan needs a roof
    dfield<HTMLInputElement>('roofPlan').disabled = P().roof.style === 'none'
    dfield<HTMLInputElement>('roofPlan').parentElement!.title = P().roof.style === 'none' ? 'Choose a roof in the 3D view first' : ''
    const box = $('drawLevels')
    box.querySelectorAll('label').forEach((l) => l.remove())
    P().levels.forEach((l, i) => {
      if (!l.walls.length) return
      const lab = document.createElement('label')
      lab.innerHTML = `<input type="checkbox" name="lv" value="${i}" checked> `
      lab.append(l.name || `Level ${i + 1}`)
      box.append(lab)
    })
    box.hidden = box.querySelectorAll('label').length < 2
    $('drawDlg').hidden = false
    void drawFit()
    dfield<HTMLInputElement>('client').focus()
  }
  /** the dialog's choices, remembered on the project */
  async function drawOptions() {
    const { defaultSheetOptions } = await import('./drawing/sheet')
    const base = defaultSheetOptions(P())
    const sc = dfield<HTMLSelectElement>('scale').value
    const o = {
      ...base,
      ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, dfield<HTMLInputElement>(k).value.trim()])),
      paper: dfield<HTMLSelectElement>('paper').value as typeof base.paper,
      scale: sc === 'auto' ? ('auto' as const) : Number(sc),
      north: Number(dfield<HTMLSelectElement>('north').value),
      dims: dfield<HTMLInputElement>('dims').checked,
      rooms: dfield<HTMLInputElement>('rooms').checked,
      areas: dfield<HTMLInputElement>('areas').checked,
      plans: dfield<HTMLInputElement>('plans').checked,
      roofPlan: dfield<HTMLInputElement>('roofPlan').checked,
      elevations: dfield<HTMLInputElement>('elevations').checked,
      sections: dfield<HTMLInputElement>('sections').checked,
      permit: dfield<HTMLInputElement>('permit').checked,
      levels: [...drawForm.querySelectorAll<HTMLInputElement>('input[name="lv"]:checked')].map((i) => Number(i.value)),
    }
    if (!o.project) o.project = base.project
    return o
  }
  function rememberDrawing(o: Awaited<ReturnType<typeof drawOptions>>) {
    const keep = { client: o.client, location: o.location, drawnBy: o.drawnBy, checkedBy: o.checkedBy, numberPrefix: o.numberPrefix, revision: o.revision, paper: o.paper, scale: o.scale, north: o.north, dims: o.dims, rooms: o.rooms, areas: o.areas, plans: o.plans, roofPlan: o.roofPlan, elevations: o.elevations, sections: o.sections, permit: o.permit }
    if (JSON.stringify(keep) !== JSON.stringify(P().sheet ?? {})) { P().sheet = keep; commit('Drawing details') }
  }
  /** say what scale each floor will print at */
  async function drawFit() {
    const { fitScale } = await import('./drawing/sheet')
    const o = await drawOptions()
    const idx = o.levels.length ? o.levels : P().levels.map((_, i) => i).filter((i) => P().levels[i].walls.length)
    if (!idx.length) { $('drawFit').textContent = 'There are no walls to draw yet.'; return }
    const fits = o.plans !== false ? idx.map((i) => `${P().levels[i].name || `Level ${i + 1}`} at 1:${o.permit ? Math.max(100, fitScale(P(), i, o).scale) : fitScale(P(), i, o).scale}`) : []
    const more = [o.roofPlan !== false && P().roof.style !== 'none' ? 'the roof plan' : '', o.elevations !== false ? 'four elevations' : '', o.sections !== false ? 'two sections' : ''].filter(Boolean)
    if (o.permit) {
      more.unshift('a cover sheet with the site data and rule checks', 'the location plan', 'the site plan at 1:200')
      if (!P().site?.entered) more.push('(enter the plot in Site & rules first: an assumed plot is used until then)')
    }
    $('drawFit').textContent = !fits.length && !more.length ? 'Choose at least one drawing.'
      : `On ${o.paper}: ${[fits.length ? `${fits.length === 1 ? 'the plan' : `${fits.length} floor plans`} (${fits.join(', ')})` : '', ...more].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`
  }
  drawForm.addEventListener('change', () => void drawFit())
  drawForm.addEventListener('submit', async (e) => {
    e.preventDefault()
    status('Drawing the sheets…')
    try {
      const { sheetsPdf } = await import('./drawing/sheet')
      const o = await drawOptions()
      rememberDrawing(o)
      const pdf = sheetsPdf(P(), o)
      said(await saveFile(`${slug()}-drawings.pdf`, new Blob([pdf as BlobPart], { type: 'application/pdf' })), 'PDF sheets')
    } catch (err) { console.error(err); status('The sheets couldn’t be made.') }
  })
  $('drawDxf').onclick = async () => {
    status('Writing the DXF…')
    try {
      const [{ planDxf, dxfBytes }, { fitScale }] = await Promise.all([import('./drawing/dxf'), import('./drawing/sheet')])
      const o = await drawOptions()
      rememberDrawing(o)
      const first = o.levels[0] ?? P().levels.findIndex((l) => l.walls.length)
      // text in the CAD file is sized for the scale the sheets would print at
      const scale = o.scale === 'auto' ? fitScale(P(), Math.max(0, first), o).scale : o.scale
      const dxf = dxfBytes(planDxf(P(), { scale, dims: o.dims, rooms: o.rooms, areas: o.areas, levels: o.levels, views: o.elevations !== false || o.sections !== false || o.roofPlan !== false, north: o.north }))
      said(await saveFile(`${slug()}-drawings.dxf`, new Blob([dxf as BlobPart], { type: 'application/dxf' })), 'DXF file (millimetres)')
    } catch (err) { console.error(err); status('The DXF couldn’t be made.') }
  }
  $('drawIfc').onclick = async () => {
    status('Writing the IFC model…')
    try {
      const { projectIfc } = await import('./drawing/ifc')
      const o = await drawOptions()
      rememberDrawing(o)
      const ifc = projectIfc(P(), { project: o.project, site: o.location, author: o.drawnBy })
      said(await saveFile(`${slug()}.ifc`, new Blob([ifc], { type: 'application/x-step' })), 'IFC model (IFC4)')
    } catch (err) { console.error(err); status('The IFC model couldn’t be made.') }
  }
  $('drawSite').onclick = () => void openRulesPanel()
  const closeDrawings = () => { $('drawDlg').hidden = true; $('drawings').focus() }
  $('drawClose').onclick = closeDrawings
  // Esc from anywhere in the dialog, fields included
  $('drawDlg').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeDrawings() } })
  $('drawDlg').onclick = (e) => { if (e.target === $('drawDlg')) closeDrawings() }
  const slug = () => P().name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan'
  const said = (r: string, what: string) => status(r === 'saved' ? `${what} ready.` : r === 'declined' ? 'Download cancelled.' : 'The download didn’t go through.')
  async function saveProjectFile() {
    const blob = new Blob([JSON.stringify(toFile(P()))], { type: 'application/json' })
    said(await saveFile(`${slug()}.ramani.json`, blob), 'Project file')
  }

  // ------------------------------------------------------------------ help
  $('help').onclick = () => { $('helpDlg').hidden = false; $('helpClose').focus() }
  $('helpClose').onclick = () => { $('helpDlg').hidden = true }
  $('helpDlg').onclick = (e) => { if (e.target === $('helpDlg')) $('helpDlg').hidden = true }

  // ------------------------------------------------------------------ keyboard
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if (e.key === 'Escape' && !$('helpDlg').hidden) { $('helpDlg').hidden = true; return }
    if (e.key === 'Escape' && !$('drawDlg').hidden) { $('drawDlg').hidden = true; return }
    // the 3D view: undo the roof, wall height and cost changes (the Studio has its own)
    if (step === 8 && !envOpen && (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) {
      e.preventDefault()
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo()
      return
    }
    if (step < 2 || step > 7 || analysing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
    if (mod) return
    if (editor.keyInput(e)) { e.preventDefault(); return }
    if (e.key.startsWith('Arrow')) {
      const st = e.shiftKey ? 0.5 : 0.05
      const v = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key]
      if (v && editor.nudge(v[0], v[1])) { e.preventDefault(); renderInspector() }
      return
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (editor.sel) { e.preventDefault(); deleteSel() } return }
    if (e.key === 'Escape') { if (editor.cancelDraft()) return; selectTool(STEPS[step].tools[0] ?? 'select'); editor.select(null); return }
    if (e.key.toLowerCase() === 'f') { editor.fit(); editor.render(); return }
    if (e.key.toLowerCase() === 'x' && editor.flipOpening(e.shiftKey ? 'hinge' : 'side')) { renderInspector(); return }
    const t = (Object.keys(TOOL) as Tool[]).find((k) => TOOL[k].key.toLowerCase() === e.key.toLowerCase())
    if (t && STEPS[step].tools.includes(t)) selectTool(t)
  })

  // ------------------------------------------------------------------ footer: help + live status
  $('footHelp').onclick = () => $('help').click()
  {
    const link = $('footStatus') as HTMLAnchorElement
    const dot = link.querySelector<HTMLElement>('.sdot')!
    const hosted = /^https?:$/.test(location.protocol) && !(window as unknown as { claude?: unknown }).claude
    if (!hosted) link.hidden = true // no status page inside the claude.ai preview
    else {
      const check = async () => {
        let state: 'ok' | 'warn' | 'fail' = 'fail', text = 'Service problem — open the status page'
        try {
          const r = await fetch('/api/health', { cache: 'no-store' })
          const j = r.ok ? await r.json() : null
          if (j?.ok) { state = 'ok'; text = 'All systems operational' }
        } catch { /* offline or down */ }
        dot.dataset.state = state
        link.title = text
        link.setAttribute('aria-label', `System status: ${text}`)
      }
      void check()
      setInterval(() => { if (step === 1 && document.visibilityState === 'visible') void check() }, 120_000)
    }
  }

  // ------------------------------------------------------------------ Claude availability
  aiMode().then((m) => {
    aiReady = !!m
    $('aiOpt').hidden = !m
    if (step >= 2 && step <= 7) renderPanel()
  })

  goStep(1)
  ;(window as unknown as { ramani: unknown }).ramani = { get project() { return P() }, get level() { return lv() }, get rooms() { return rooms }, get viewer() { return viewer }, editor, goStep, commit: (l: string) => commit(l), get doorsOut() { return doorsOut } }
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

// Last-resort error reporting: show a small notice instead of failing silently.
let lastErr = 0
function reportError(err: unknown) {
  console.error(err)
  const msg = String((err as Error)?.message ?? err ?? '')
  if (/AbortError|ResizeObserver loop|cancelled/i.test(msg) || Date.now() - lastErr < 4000) return
  lastErr = Date.now()
  const t = document.createElement('div')
  t.className = 'err-toast'
  t.setAttribute('role', 'alert')
  t.textContent = 'Something went wrong. Your work is saved — if things look off, reload the page.'
  document.body.append(t)
  setTimeout(() => t.remove(), 6000)
}
window.addEventListener('error', (e) => reportError(e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => reportError(e.reason))
