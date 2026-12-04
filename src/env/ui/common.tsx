/** Small shared controls for the Environment Studio panels. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { StoreApi } from 'zustand/vanilla'
import type { Viewer } from '../../viewer'
import type { Project } from '../../model'
import type { ProjectState } from '../../store'
import type { Entry } from '../presets'
import type { Rect } from '../model'
import { thumb } from '../thumbs'

/** what the studio needs from the app */
export interface StudioApi {
  store: StoreApi<ProjectState>
  project(): Project
  viewer(): Viewer | null
  /** the walls' bounding box (plan m) */
  building(): Rect | null
  /** the building plus a margin: terrain stays flat here */
  keep(): Rect | null
  entry(): Entry | null
  /** record an undoable change, save, and update the 3D */
  commit(label: string): void
  /** update the 3D without recording (during a drag) */
  live(): void
  undo(): string | null
  redo(): string | null
  canUndo(): boolean
  canRedo(): boolean
  close(): void
  /** the floors that have walls, lowest first */
  floors(): { index: number; name: string; elevation: number }[]
  /** show the building up to this floor (undefined: all of it, with the roof) */
  showFloor(index: number | undefined): void
}

export function Thumb({ id, alt }: { id: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(() => thumb(id, (u) => setUrl(u)))
  useEffect(() => {
    let live = true
    const now = thumb(id, (u) => { if (live) setUrl(u) })
    if (now !== null) setUrl(now)
    return () => { live = false }
  }, [id])
  return url ? <img src={url} alt={alt} draggable={false} /> : <span className="es-thumb-wait" aria-hidden="true" />
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="es-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

/** a number input that commits on blur / Enter, so typing doesn't record every keystroke */
export function Num({ value, onChange, step = 0.1, min, max, digits = 2, suffix }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; digits?: number; suffix?: string }) {
  const [text, setText] = useState(value.toFixed(digits))
  useEffect(() => setText(value.toFixed(digits)), [value, digits])
  const done = () => {
    const v = parseFloat(text)
    if (!Number.isFinite(v)) { setText(value.toFixed(digits)); return }
    const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))
    if (c !== value) onChange(c)
    setText(c.toFixed(digits))
  }
  return (
    <span className="es-num">
      <input type="number" inputMode="decimal" step={step} min={min} max={max} value={text} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      {suffix && <i>{suffix}</i>}
    </span>
  )
}

/** a name field that records one change when you finish typing (blur or Enter), not one per key */
export function NameInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const done = () => { const t = text.trim(); if (t && t !== value) onChange(t); else setText(value) }
  return <input className="es-name" value={text} aria-label="Name" onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

/** a colour picker that records one change when the picker closes (native change), not one per drag step */
export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const cb = useRef(onChange); cb.current = onChange
  useEffect(() => {
    const el = ref.current!
    el.value = value
    const h = () => { if (el.value !== value) cb.current(el.value) }
    el.addEventListener('change', h)
    return () => el.removeEventListener('change', h)
  }, [value])
  return <input ref={ref} type="color" aria-label={label} defaultValue={value} />
}

/** a slider that shows its value while dragging and records one change on release */
export function Range({ value, min, max, step, onChange, label, format }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; format: (v: number) => string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const ref = useRef<HTMLInputElement>(null)
  const cb = useRef(onChange); cb.current = onChange
  useEffect(() => {
    const el = ref.current!
    const h = () => cb.current(parseFloat(el.value))
    el.addEventListener('change', h)
    return () => el.removeEventListener('change', h)
  }, [])
  return (
    <label className="es-field">
      <span>{label}: {format(v)}</span>
      <input ref={ref} type="range" min={min} max={max} step={step} value={v} onChange={(e) => setV(parseFloat(e.target.value))} />
    </label>
  )
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="es-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" className={o.id === value ? 'on' : ''} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  )
}

export function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="es-toggle">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

export const deg = (r: number) => ((r * 180) / Math.PI + 360) % 360
export const rad = (d: number) => (d * Math.PI) / 180
