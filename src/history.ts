/**
 * Undo history as labelled changes. A change holds only the parts of the model that differed
 * ("set this path to this value"), forwards and backwards — not a copy of the whole model.
 *
 * Arrays of objects with ids (walls, openings, labels, levels, objects) are compared item by
 * item when the ids line up, so editing one wall records that wall only. When items are added,
 * removed or reordered, the array is recorded whole.
 */

export type Path = (string | number)[]
/** set `path` to `value`; `undefined` removes the key */
export interface Patch { path: Path; value: unknown }
export interface Change { label: string; redo: Patch[]; undo: Patch[] }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v))

/** paths left out of history (the uploaded drawing never changes after it is opened) */
export const SKIP: Path[] = [['underlay', 'image']]
const skipped = (path: Path) => SKIP.some((s) => s.length === path.length && s.every((k, i) => k === path[i]))

const sameIds = (a: unknown[], b: unknown[]) =>
  a.length === b.length && a.every((x, i) => isObj(x) && isObj(b[i]) && 'id' in x && x.id === (b[i] as Obj).id)

/** patches that turn `a` into `b` */
export function diff(a: unknown, b: unknown, path: Path = [], out: Patch[] = []): Patch[] {
  if (skipped(path) || Object.is(a, b)) return out
  if (Array.isArray(a) && Array.isArray(b)) {
    const itemwise = sameIds(a, b) || (a.length === b.length && a.every((x) => !isObj(x) && !Array.isArray(x)))
    if (!itemwise) { out.push({ path, value: clone(b) }); return out }
    a.forEach((x, i) => diff(x, b[i], [...path, i], out))
    return out
  }
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in b)) { if (!skipped([...path, k])) out.push({ path: [...path, k], value: undefined }) }
      else diff(a[k], b[k], [...path, k], out)
    }
    return out
  }
  out.push({ path, value: clone(b) })
  return out
}

/** apply patches to `target` in place */
export function apply(target: unknown, patches: Patch[]) {
  for (const { path, value } of patches) {
    if (!path.length) continue
    let o = target as Obj
    for (let i = 0; i < path.length - 1; i++) o = o[path[i] as string] as Obj
    const k = path[path.length - 1] as string
    if (value === undefined) delete o[k]
    else o[k] = clone(value)
  }
}

/** the change from `before` to `after`, or null when nothing differs */
export function change(label: string, before: unknown, after: unknown): Change | null {
  const redo = diff(before, after)
  if (!redo.length) return null
  return { label, redo, undo: diff(after, before) }
}

/** a copy for history: everything except skipped paths */
export function snapshot<T>(v: T): T {
  const c = clone({ ...(v as Obj), underlay: { ...((v as Obj).underlay as Obj), image: null } }) as T
  return c
}
