/** Small shared controls for the Environment Studio panels. */
import { useEffect, useState, type ReactNode } from 'react'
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
