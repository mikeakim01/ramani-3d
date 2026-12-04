/**
 * ENVIRONMENT STUDIO: the workspace for the building's surroundings.
 * Left: asset library. Centre: the 3D view (selection, gizmo, placing, brushes, drawing).
 * Top: presets, time of day, quality, tools. Right: properties of the selection.
 *
 * Every change goes through `api.commit(label)`, so it is undoable, autosaved and
 * shown at once; only the parts of the 3D that changed are rebuilt.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { assetById, groundById, groundIndex, LINE_TYPES } from '../catalog'
import { addNeighbour, envId, paintGround, sculpt, QUALITIES, TIMES, type EnvObject, type Environment, type LineKind, type SculptMode, type Slot } from '../model'
import { PRESETS, buildPreset, deleteCustom, fromSaved, listSaved, saveCustom, toSaved } from '../presets'
import { defaultLook } from '../people'
import type { EnvPick, GizmoMode } from '../../viewer'
import { lineHandles, zoneCorners, zoneHandles, type Handle } from '../handles'
import { Inspector } from './Inspector'
import { Library } from './Library'
import { Seg, Toggle, type StudioApi } from './common'

type Tool =
  | { kind: 'select' }
  | { kind: 'place'; asset: string }
  | { kind: 'paint'; ground: string }
  | { kind: 'sculpt'; mode: SculptMode }
  | { kind: 'line'; line: LineKind }
  | { kind: 'zone' }

/** touch screens get "tap" wording; there's no drag-and-drop from the library on touch */
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const verb = touch ? 'Tap' : 'Click'

/** phones: the library is a bottom sheet — tucked (tabs only), peek, or open */
export type LibSheet = 'tucked' | 'peek' | 'open'

const LINE_LABEL: Record<LineKind, string> = { road: 'Road', driveway: 'Driveway', path: 'Path', wall: 'Wall', fence: 'Fence', hedge: 'Hedge' }

export function Studio({ api }: { api: StudioApi }) {
  // re-render when the project changes (edits, undo, redo)
  useSyncExternalStore(api.store.subscribe, () => api.store.getState().rev)
  const env = api.project().environment!
  const [sel, setSel] = useState<EnvPick | null>(null)
  const [tool, setTool] = useState<Tool>({ kind: 'select' })
  const [gizmo, setGizmo] = useState<GizmoMode>('translate')
  const [brush, setBrush] = useState({ radius: 2.5, strength: 0.25 })
  const [pts, setPts] = useState<{ x: number; y: number }[]>([])
  const [msg, setMsg] = useState('')
  const [guides, setGuides] = useState(true)
  const [snap, setSnap] = useState(true)
  const snapRef = useRef(snap); snapRef.current = snap
  /** the point of the selected line last clicked: Delete removes it */
  const [point, setPoint] = useState(-1)
  const pointRef = useRef(point); pointRef.current = point
  useEffect(() => { setPoint(-1) }, [sel])
  /** the floor furniture goes on (an index into the project's levels); undefined: the ground */
  const [floor, setFloor] = useState<number | undefined>(undefined)
  const floorRef = useRef(floor); floorRef.current = floor
  const floors = api.floors()
  const [fps, setFps] = useState(0)
  const [lib, setLib] = useState<LibSheet>('peek')
  const autoTucked = useRef(false)
  const [, force] = useState(0)
  const toolRef = useRef(tool); toolRef.current = tool
  const ptsRef = useRef(pts); ptsRef.current = pts
  const selRef = useRef(sel); selRef.current = sel
  const brushRef = useRef(brush); brushRef.current = brush
  const gizmoRef = useRef(gizmo); gizmoRef.current = gizmo
  const v = api.viewer()!

  const say = (t: string) => setMsg(t)
  const select = useCallback((p: EnvPick | null) => {
    setSel(p)
    const e = api.project().environment!
    const locked = p?.kind === 'object' ? !!e.objects.find((o) => o.id === p.id)?.locked : false
    api.viewer()?.select(p, locked)
  }, [api])

  // ---------------------------------------------------------------- placing things
  const place = useCallback((asset: string, at: { x: number; y: number }, keep = false) => {
    const e = api.project().environment!
    const a = assetById(asset)
    if (!a || !a.category) return
    const n = e.objects.filter((o) => o.asset === asset).length + 1
    const b = api.building()
    const c = b ? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 } : { x: 0, y: 0 }
    const person = a.category === 'person'
    // furniture and people go on the chosen floor; everything else stays on the ground
    const up = floorHeight(asset) ?? 0
    const o: EnvObject = {
      id: envId('o'), asset, category: a.category, name: `${a.name} ${n}`, x: at.x, y: at.y, lift: Math.max(0, Math.round(up * 1000) / 1000),
      // people face the house; furniture squares up to it (quarter turns, front towards it);
      // plants get a random turn so rows don't look stamped
      rot: person ? Math.atan2(c.x - at.x, c.y - at.y)
        : a.category === 'furniture' ? Math.round(Math.atan2(c.x - at.x, c.y - at.y) / (Math.PI / 2)) * (Math.PI / 2)
        : Math.random() * Math.PI * 2,
      scale: [1, 1, 1], material: null, visible: true,
      ...(person ? { anim: { clip: 'idle', speed: 1 }, look: { ...defaultLook(asset, n * 7 + e.objects.length) } } : {}),
    }
    e.objects.push(o)
    api.commit(`Add ${a.name.toLowerCase()}`)
    if (!keep) { setTool({ kind: 'select' }); select({ kind: 'object', id: o.id }) }
    say(`${a.name} placed. ${keep ? `${verb} again to add another.` : touch ? 'Drag the arrows to move it, or edit its details.' : 'Drag the arrows to move it; the properties are on the right.'}`)
  }, [api, select])

  // viewer callbacks: clicks on the ground, picks, gizmo moves, brushes
  useEffect(() => {
    v.envEdit = true
    v.turntable = false
    v.frameEnv()
    v.showLabels(false)
    v.env.setGuides(true)
    v.onEnvPick = (p) => { if (toolRef.current.kind === 'select') { setSel(p); select(p) } }
    v.onEnvMove = (p, m) => {
      const e = api.project().environment!
      const o = e.objects.find((x) => x.id === p.id)
      if (!o) return
      const mode = gizmoRef.current
      Object.assign(o, { x: m.x, y: m.y, lift: Math.round(m.lift * 100) / 100 < 0.02 ? 0 : m.lift, rot: m.rot, scale: m.scale })
      api.commit(`${mode === 'rotate' ? 'Rotate' : mode === 'scale' ? 'Resize' : 'Move'} ${o.name.toLowerCase()}`)
    }
    v.onEnvPlace = (pt) => {
      const t = toolRef.current
      if (t.kind === 'place') place(t.asset, pt, false)
      else if (t.kind === 'line') {
        const now = performance.now()
        const last = ptsRef.current[ptsRef.current.length - 1]
        // a second click on the same spot finishes the line
        if (last && Math.hypot(last.x - pt.x, last.y - pt.y) < 0.4 && now - lastClick.current < 450) { finishLine(); return }
        lastClick.current = now
        setPts([...ptsRef.current, pt])
      } else if (t.kind === 'zone') {
        if (!ptsRef.current.length) { setPts([pt]); say(`Now ${verb.toLowerCase()} the opposite corner of the planting zone.`) }
        else finishZone(ptsRef.current[0], pt)
      }
    }
    return () => {
      api.showFloor(undefined)
      v.envEdit = false
      v.placing = false
      v.brush = null
      v.onEnvPick = v.onEnvMove = v.onEnvPlace = undefined
      v.onHover = undefined
      v.setSketch(null)
      v.setBrushRing(null)
      v.select(null)
      v.env.setGuides(false)
      v.showLabels(true)
    }
  }, [v, api, select, place])
  const lastClick = useRef(0)

  // panels sit under the top bar, whose height depends on how it wraps
  const topRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const t = topRef.current, r = rootRef.current
    if (!t || !r) return
    const ro = new ResizeObserver(() => r.style.setProperty('--es-top', `${t.offsetHeight + 6}px`))
    ro.observe(t)
    return () => ro.disconnect()
  }, [])

  /** furniture and people go on the chosen floor: the height (m) a click lands at, or null for the ground */
  const floorHeight = (asset: string) => {
    const c = assetById(asset)?.category
    const fl = floorRef.current
    return fl !== undefined && (c === 'furniture' || c === 'person') ? api.project().levels[fl]?.elevation ?? null : null
  }
  useEffect(() => { v.placeHeight = tool.kind === 'place' ? floorHeight(tool.asset) : null })

  // the tool decides what the pointer does in the view
  useEffect(() => {
    v.placing = tool.kind === 'place' || tool.kind === 'line' || tool.kind === 'zone'
    v.brush = null
    v.onHover = undefined
    v.setBrushRing(null)
    if (tool.kind !== 'select') select(null)
    if (tool.kind === 'paint' || tool.kind === 'sculpt') {
      const e = () => api.project().environment!
      const keep = api.keep()
      let dirty = false
      v.onHover = (pt) => v.setBrushRing(pt, brushRef.current.radius)
      v.brush = (pt, phase) => {
        const en = e()
        if (phase !== 'up') {
          v.env.deferGrass = true
          if (tool.kind === 'paint') en.terrain = paintGround(en.terrain, pt.x, pt.y, brushRef.current.radius, groundIndex(tool.ground))
          else en.terrain = sculpt(en.terrain, keep, pt.x, pt.y, brushRef.current.radius, brushRef.current.strength * (phase === 'down' ? 1 : 0.35), tool.mode)
          dirty = true
          api.live()
        } else {
          v.env.deferGrass = false
          if (dirty) api.commit(tool.kind === 'paint' ? `Paint ${assetLabel(tool.ground)}` : `Sculpt terrain (${tool.mode})`)
          dirty = false
        }
      }
    }
    // phones: get the library out of the way while the ground is being used
    if (tool.kind !== 'select') { setLib((l) => { if (l !== 'tucked') autoTucked.current = true; return 'tucked' }) }
    else if (autoTucked.current) { autoTucked.current = false; setLib('peek') }
    if (tool.kind === 'place') say(`${verb} the ground to place ${assetById(tool.asset)?.name.toLowerCase() ?? 'it'}${touch ? '.' : ' — or drag it from the library.'}`)
    else if (tool.kind === 'paint') say(`Paint ${assetLabel(tool.ground)}: drag on the ground.${touch ? '' : ' Esc to stop.'}`)
    else if (tool.kind === 'sculpt') say(`${tool.mode[0].toUpperCase() + tool.mode.slice(1)} the terrain: drag on the ground. The ground under the building never changes.`)
    else if (tool.kind === 'line') say(`${verb} points for the ${LINE_LABEL[tool.line].toLowerCase()}, then ${touch ? 'tap Finish' : 'double-click or press Enter'}.${touch ? '' : ' Esc to cancel.'}`)
    else if (tool.kind === 'zone') say(`${verb} one corner of the planting zone.`)
    setPts([])
  }, [tool, v, api, select])

  useEffect(() => { v.setSketch(pts.length ? pts : null, tool.kind === 'zone') }, [pts, v, tool.kind])
  useEffect(() => { v.setGizmoMode(gizmo) }, [gizmo, v])
  useEffect(() => { v.setSnap(snap) }, [snap, v])

  // ---------------------------------------------------------------- handles on the selected line or zone
  const rev = api.store.getState().rev
  useEffect(() => {
    const e = api.project().environment!
    if (tool.kind !== 'select' || !sel) { v.setHandles(null); return }
    if (sel.kind === 'line') {
      const l = e.lines.find((x) => x.id === sel.id)
      v.setHandles(l && !l.locked && l.visible ? lineHandles(l.points) : null, point)
    } else if (sel.kind === 'zone') {
      const z = e.zones.find((x) => x.id === sel.id)
      v.setHandles(z && !z.locked && z.visible ? zoneHandles(z) : null)
    } else v.setHandles(null)
  }, [sel, tool.kind, rev, point, v, api])
  useEffect(() => () => v.setHandles(null), [v])

  const removePoint = useCallback((i: number) => {
    const s = selRef.current
    const line = s?.kind === 'line' ? api.project().environment!.lines.find((x) => x.id === s.id) : undefined
    if (!line || i < 0 || i >= line.points.length) return false
    if (line.points.length <= 2) { say('A line needs at least two points.'); return true }
    line.points = line.points.filter((_, k) => k !== i)
    setPoint(-1)
    api.commit(`Remove a point from ${line.name.toLowerCase()}`)
    say('Point removed.')
    return true
  }, [api])

  // a handle drag edits a working copy shown as a sketch; letting go writes it back as one undo step
  const dragRef = useRef<null | { h: Handle; start: { x: number; y: number }; pts: { x: number; y: number }[]; zone?: { x: number; y: number; w: number; h: number; rot: number }; moved: boolean }>(null)
  useEffect(() => {
    const sn = (q: { x: number; y: number }) => (snapRef.current ? { x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 } : q)
    v.onHandle = (h, pt, phase) => {
      const s = selRef.current
      const e = api.project().environment!
      const line = s?.kind === 'line' ? e.lines.find((x) => x.id === s.id) : undefined
      const zone = s?.kind === 'zone' ? e.zones.find((x) => x.id === s.id) : undefined
      if (!line && !zone) return
      if (phase === 'double') {
        if (line && h.kind === 'point') removePoint(h.i)
        return
      }
      if (phase === 'down') {
        const pts = line ? line.points.map((q) => ({ ...q })) : []
        // dragging a "between" handle adds a point there
        if (line && h.kind === 'insert') pts.splice(h.i + 1, 0, { x: h.x, y: h.y })
        dragRef.current = { h: line && h.kind === 'insert' ? { ...h, kind: 'point', i: h.i + 1 } : h, start: pt, pts, zone: zone ? { x: zone.x, y: zone.y, w: zone.w, h: zone.h, rot: zone.rot } : undefined, moved: h.kind === 'insert' }
        return
      }
      const d = dragRef.current
      if (!d) return
      if (Math.hypot(pt.x - d.start.x, pt.y - d.start.y) > 0.05) d.moved = true
      if (line) {
        if (d.h.kind === 'point') d.pts[d.h.i] = sn(pt)
        else if (d.h.kind === 'move') {
          const o = line.points[0], to = sn({ x: o.x + pt.x - d.start.x, y: o.y + pt.y - d.start.y })
          d.pts = line.points.map((q) => ({ x: q.x + to.x - o.x, y: q.y + to.y - o.y }))
        }
        if (phase === 'move') { v.setSketch(d.pts, false); v.setHandles(lineHandles(d.pts)); return }
        dragRef.current = null
        v.setSketch(null)
        if (!d.moved) {
          // a click on a point picks it (Delete removes it)
          if (d.h.kind === 'point') { setPoint(d.h.i); say(`Point ${d.h.i + 1} of ${line.points.length}: drag it, or press Delete to remove it.`) }
          v.setHandles(lineHandles(line.points), d.h.kind === 'point' ? d.h.i : -1)
          return
        }
        setPoint(-1)
        line.points = d.pts
        api.commit(`${d.h.kind === 'move' ? 'Move' : 'Reshape'} ${line.name.toLowerCase()}`)
        return
      }
      if (zone && d.zone) {
        const z = { ...d.zone }
        if (d.h.kind === 'move') {
          const c = sn({ x: d.zone.x + pt.x - d.start.x, y: d.zone.y + pt.y - d.start.y })
          z.x = c.x; z.y = c.y
        } else if (d.h.kind === 'size') {
          // the corner follows the pointer; the centre stays put
          const c = Math.cos(z.rot), si = Math.sin(z.rot)
          const dx = pt.x - z.x, dy = pt.y - z.y
          const u = dx * c + dy * si, w = -dx * si + dy * c
          const r = (n: number) => (snapRef.current ? Math.round(n * 10) / 10 : n)
          z.w = Math.max(0.5, r(Math.abs(u) * 2)); z.h = Math.max(0.5, r(Math.abs(w) * 2))
        }
        if (phase === 'move') { v.setSketch(zoneCorners(z), true); v.setHandles(zoneHandles(z)); return }
        dragRef.current = null
        v.setSketch(null)
        if (!d.moved) { v.setHandles(zoneHandles(zone)); return }
        Object.assign(zone, { x: z.x, y: z.y, w: z.w, h: z.h })
        api.commit(`${d.h.kind === 'move' ? 'Move' : 'Resize'} ${zone.name.toLowerCase()}`)
      }
    }
    return () => { v.onHandle = undefined }
  }, [v, api, removePoint])
  useEffect(() => { v.env.setGuides(guides) }, [guides, v])

  const finishLine = useCallback(() => {
    const t = toolRef.current
    const p = ptsRef.current
    if (t.kind !== 'line') return
    if (p.length < 2) { say('A line needs at least two points.'); return }
    const def = LINE_TYPES.find((x) => x.kind === t.line)!
    const e = api.project().environment!
    const n = e.lines.filter((l) => l.kind === t.line).length + 1
    const id = envId('l')
    e.lines.push({ id, kind: t.line, name: `${def.name} ${n}`, points: p, width: def.width, height: def.height, material: def.materials[0], visible: true })
    api.commit(`Draw ${def.name.toLowerCase()}`)
    setPts([])
    setTool({ kind: 'select' })
    select({ kind: 'line', id })
  }, [api, select])

  const finishZone = useCallback((a: { x: number; y: number }, b: { x: number; y: number }) => {
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
    if (w < 0.5 || h < 0.5) { say('Too small: drag the zone at least half a metre each way.'); setPts([]); return }
    const e = api.project().environment!
    const id = envId('z')
    e.zones.push({ id, name: `Planting zone ${e.zones.length + 1}`, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w, h, rot: 0, asset: 'plant.flowers', spacing: 0.7, visible: true })
    api.commit('Add planting zone')
    setPts([])
    setTool({ kind: 'select' })
    select({ kind: 'zone', id })
  }, [api, select])

  // ---------------------------------------------------------------- selection actions
  const remove = useCallback(() => {
    const s = selRef.current
    if (!s) return
    const e = api.project().environment!
    if (s.kind === 'object') { const o = e.objects.find((x) => x.id === s.id); if (o?.locked) { say(`${o.name} is locked. Unlock it to delete.`); return } e.objects = e.objects.filter((x) => x.id !== s.id) }
    if (s.kind === 'line') e.lines = e.lines.filter((x) => x.id !== s.id)
    if (s.kind === 'zone') e.zones = e.zones.filter((x) => x.id !== s.id)
    if (s.kind === 'neighbour') e.neighbours = e.neighbours.filter((x) => x.id !== s.id)
    select(null)
    api.commit(s.kind === 'neighbour' ? 'Remove neighbouring house' : 'Delete')
  }, [api, select])

  const duplicate = useCallback(() => {
    const s = selRef.current
    if (!s) return
    const e = api.project().environment!
    if (s.kind === 'object') {
      const o = e.objects.find((x) => x.id === s.id)
      if (!o) return
      const c = { ...structuredClone(o), id: envId('o'), name: `${o.name} copy`, x: o.x + 1.5, y: o.y + 1.5, locked: false }
      e.objects.push(c)
      api.commit(`Duplicate ${o.name.toLowerCase()}`)
      select({ kind: 'object', id: c.id })
    } else if (s.kind === 'zone') {
      const z = e.zones.find((x) => x.id === s.id)
      if (!z) return
      const c = { ...structuredClone(z), id: envId('z'), name: `${z.name} copy`, x: z.x + z.w + 1 }
      e.zones.push(c)
      api.commit('Duplicate planting zone')
      select({ kind: 'zone', id: c.id })
    }
  }, [api, select])

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); const l = e.shiftKey ? api.redo() : api.undo(); if (l) say(`${e.shiftKey ? 'Redone' : 'Undone'}: ${l.toLowerCase()}.`); select(selRef.current); return }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); const l = api.redo(); if (l) say(`Redone: ${l.toLowerCase()}.`); return }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return }
      if (mod) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selRef.current) { e.preventDefault(); if (!(pointRef.current >= 0 && removePoint(pointRef.current))) remove() }
        return
      }
      if (e.key === 'Enter' && toolRef.current.kind === 'line') { finishLine(); return }
      if (e.key === 'Escape') { if (toolRef.current.kind !== 'select') setTool({ kind: 'select' }); else select(null); say(''); return }
      const k = e.key.toLowerCase()
      if (k === 'm' || k === 'g') setGizmo('translate')
      else if (k === 'r') setGizmo('rotate')
      else if (k === 's') setGizmo('scale')
      else if (k === 'q') setSnap((x) => !x)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [api, duplicate, remove, removePoint, finishLine, select])

  // ---------------------------------------------------------------- drag and drop from the library onto the view
  useEffect(() => {
    const el = v.el
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('text/x-ramani-asset')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }
    const drop = (e: DragEvent) => {
      const id = e.dataTransfer?.getData('text/x-ramani-asset')
      if (!id) return
      e.preventDefault()
      const pt = v.planPointAt(e.clientX, e.clientY, floorHeight(id))
      if (pt) place(id, pt)
    }
    el.addEventListener('dragover', over)
    el.addEventListener('drop', drop)
    return () => { el.removeEventListener('dragover', over); el.removeEventListener('drop', drop) }
  }, [v, place])

  // frame rate, for the performance readout
  useEffect(() => {
    let n = 0, t0 = performance.now(), raf = 0
    const tick = () => { n++; const t = performance.now(); if (t - t0 > 1000) { setFps(Math.round((n * 1000) / (t - t0))); n = 0; t0 = t; force((x) => x + 1) } raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // ---------------------------------------------------------------- settings
  const set = (label: string, f: (e: Environment) => void) => { f(api.project().environment!); api.commit(label) }
  const applyPreset = (id: string) => {
    const b = api.building()
    if (!b) return
    const prev = api.project().environment
    const custom = id.startsWith('custom:') ? listSaved().find((s) => `custom:${s.name}` === id) : null
    api.project().environment = custom ? fromSaved(custom, b, api.entry(), api.keep(), prev) : buildPreset(id, b, api.entry(), api.keep(), prev)
    select(null)
    api.commit(`Apply ${custom ? custom.name : PRESETS.find((p) => p.id === id)?.name ?? id} surroundings`)
    say('Preset applied. Everything in it can be moved, changed or deleted — Undo brings back what was there.')
  }
  const saved = listSaved()
  const presetId = env.settings.preset ?? ''

  return (
    <div className={`es lib-${lib} ${sel ? 'has-sel' : ''} ${tool.kind !== 'select' ? 'tooling' : ''}`} ref={rootRef}>
      <div className="es-top" ref={topRef} role="toolbar" aria-label="Environment tools">
        <div className="es-group">
          <label className="es-sel">Preset
            <select value={presetId} onChange={(e) => e.target.value && applyPreset(e.target.value)} aria-label="Environment preset">
              <option value="">Custom layout</option>
              <optgroup label="Presets">{PRESETS.map((p) => <option key={p.id} value={p.id} title={p.blurb}>{p.name}</option>)}</optgroup>
              {saved.length > 0 && <optgroup label="Saved">{saved.map((s) => <option key={s.name} value={`custom:${s.name}`}>{s.name}</option>)}</optgroup>}
            </select>
          </label>
          <button type="button" onClick={() => presetId && applyPreset(presetId)} disabled={!presetId} title="Put the preset back as it was">Reset</button>
          <button type="button" onClick={() => {
            const name = window.prompt('Name for this layout', `My layout ${saved.length + 1}`)?.trim()
            if (!name) return
            const b = api.building()
            if (b && saveCustom(toSaved(api.project().environment!, b, name))) { set(`Save layout “${name}”`, (e) => { e.settings.preset = `custom:${name}` }); say(`Saved “${name}”. It’s in the preset list, for this and other plans.`) }
            else say('This browser would not save the layout.')
          }}>Save as preset</button>
          {presetId.startsWith('custom:') && <button type="button" onClick={() => { deleteCustom(presetId.slice(7)); set('Forget saved layout', (e) => { e.settings.preset = null }) }}>Delete preset</button>}
        </div>
        {floors.length > 1 && (
          <div className="es-group">
            <label className="es-sel">Floor
              <select value={floor === undefined ? '' : String(floor)} aria-label="Floor to furnish" onChange={(e) => {
                const i = e.target.value === '' ? undefined : Number(e.target.value)
                setFloor(i)
                // look inside: show the house up to that floor, without the roof
                api.showFloor(i)
                say(i === undefined ? 'Placing on the ground and the ground floor.' : `Furniture and people now go on the ${api.project().levels[i].name.toLowerCase()}; the floors above are hidden.`)
              }}>
                <option value="">Ground &amp; outside</option>
                {floors.slice(1).map((f) => <option key={f.index} value={String(f.index)}>{f.name}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="es-group">
          <Seg label="Time of day" value={env.settings.time} options={TIMES} onChange={(t) => set(`Time of day: ${t}`, (e) => { e.settings.time = t })} />
        </div>
        <div className="es-group">
          <span className="es-lab">Quality</span>
          <Seg label="Quality" value={env.settings.quality} options={QUALITIES} onChange={(q) => set(`Quality: ${q}`, (e) => { e.settings.quality = q })} />
        </div>
        <div className="es-group es-toggles">
          <Toggle on={env.settings.visible} onChange={(on) => set(on ? 'Show surroundings' : 'Hide surroundings', (e) => { e.settings.visible = on })}>Surroundings</Toggle>
          <Toggle on={env.settings.sky} onChange={(on) => set(on ? 'Sky on' : 'Sky off', (e) => { e.settings.sky = on })}>Sky</Toggle>
          <Toggle on={env.settings.denseGrass} onChange={(on) => set(on ? 'Dense grass on' : 'Dense grass off', (e) => { e.settings.denseGrass = on })}>Dense grass</Toggle>
          <Toggle on={env.settings.animatePeople} onChange={(on) => set(on ? 'Animate people' : 'Still people', (e) => { e.settings.animatePeople = on })}>Animate people</Toggle>
          <Toggle on={guides} onChange={setGuides}>Plot guides</Toggle>
        </div>
        <div className="es-group es-right-end">
          <button type="button" onClick={() => { const l = api.undo(); if (l) say(`Undone: ${l.toLowerCase()}.`); select(selRef.current) }} disabled={!api.canUndo()} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
          <button type="button" onClick={() => { const l = api.redo(); if (l) say(`Redone: ${l.toLowerCase()}.`) }} disabled={!api.canRedo()} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button>
          <button type="button" className="es-close" onClick={api.close}>Done</button>
        </div>
      </div>

      <div className="es-tools" role="toolbar" aria-label="Edit tools" style={{ top: 'calc(var(--es-top, 98px) + 4px)' }}>
        <button type="button" className={tool.kind === 'select' && gizmo === 'translate' ? 'on' : ''} onClick={() => { setTool({ kind: 'select' }); setGizmo('translate') }} title="Select and move (M)">Move</button>
        <button type="button" className={tool.kind === 'select' && gizmo === 'rotate' ? 'on' : ''} onClick={() => { setTool({ kind: 'select' }); setGizmo('rotate') }} title="Rotate (R)">Rotate</button>
        <button type="button" className={tool.kind === 'select' && gizmo === 'scale' ? 'on' : ''} onClick={() => { setTool({ kind: 'select' }); setGizmo('scale') }} title="Resize (S)">Resize</button>
        <button type="button" className={snap ? 'on' : ''} aria-pressed={snap} onClick={() => setSnap(!snap)} title="Snap: moves in 10 cm steps, turns in 15° steps (Q)">Snap</button>
        <span className="sep" />
        {(['raise', 'lower', 'smooth', 'flatten'] as SculptMode[]).map((m) => (
          <button key={m} type="button" className={tool.kind === 'sculpt' && tool.mode === m ? 'on' : ''} onClick={() => setTool({ kind: 'sculpt', mode: m })} title={`Terrain: ${m}`}>{m[0].toUpperCase() + m.slice(1)}</button>
        ))}
        <span className="sep" />
        {(Object.keys(LINE_LABEL) as LineKind[]).map((k) => (
          <button key={k} type="button" className={tool.kind === 'line' && tool.line === k ? 'on' : ''} onClick={() => setTool({ kind: 'line', line: k })} title={`Draw a ${LINE_LABEL[k].toLowerCase()}`}>{LINE_LABEL[k]}</button>
        ))}
        <button type="button" className={tool.kind === 'zone' ? 'on' : ''} onClick={() => setTool({ kind: 'zone' })} title="Planting zone: two corners">Planting zone</button>
        {(tool.kind === 'paint' || tool.kind === 'sculpt') && (
          <span className="es-brush">
            <label>Brush <input type="range" min={0.5} max={10} step={0.5} value={brush.radius} onChange={(e) => setBrush({ ...brush, radius: parseFloat(e.target.value) })} /> {brush.radius} m</label>
            {tool.kind === 'sculpt' && <label>Strength <input type="range" min={0.05} max={1} step={0.05} value={brush.strength} onChange={(e) => setBrush({ ...brush, strength: parseFloat(e.target.value) })} /></label>}
          </span>
        )}
        {tool.kind === 'line' && pts.length > 1 && <button type="button" className="on" onClick={finishLine}>Finish {LINE_LABEL[tool.line].toLowerCase()}</button>}
      </div>

      <Library
        sheet={lib}
        onSheet={(st) => { autoTucked.current = false; setLib(st) }}
        env={env}
        placing={tool.kind === 'place' ? tool.asset : null}
        painting={tool.kind === 'paint' ? tool.ground : null}
        onPlace={(a) => setTool(tool.kind === 'place' && tool.asset === a ? { kind: 'select' } : { kind: 'place', asset: a })}
        onPaint={(g) => setTool(tool.kind === 'paint' && tool.ground === g ? { kind: 'select' } : { kind: 'paint', ground: g })}
        onBase={(g) => set(`Ground: ${assetLabel(g)}`, (e) => { e.terrain.base = g })}
        onAddNeighbour={(style, slot: Slot) => {
          const e = api.project().environment!
          const r = addNeighbour(e, style, slot)
          if (!r.ok) { say(r.reason!); return }
          api.commit('Add neighbouring house')
          select({ kind: 'neighbour', id: r.neighbour!.id })
        }}
      />

      <Inspector api={api} env={env} sel={sel} onSelect={select} onDuplicate={duplicate} onDelete={remove} />

      <div className="es-status" role="status" aria-live="polite">
        <span>{msg || (touch ? 'Tap an object to edit it. Tap a library item, then the ground, to place it.' : 'Click an object to select it. Drag from the library to place. M / R / S: move, rotate, resize.')}</span>
        <span className="es-fps">{fps} fps</span>
      </div>
    </div>
  )
}

const assetLabel = (groundId: string) => (groundById(groundId)?.name ?? groundId).toLowerCase()

