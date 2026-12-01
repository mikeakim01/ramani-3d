/**
 * Autosave, kept in this browser only (IndexedDB). Nothing here leaves the device.
 *
 * IndexedDB has no ~5 MB ceiling like localStorage, so a plan with a large
 * drawing is saved too. Older autosaves in localStorage ('ramani3d.v3' and the
 * pre-metre 'ramani3d.v2') are read once, moved into IndexedDB and removed.
 */
import { readProject, toFile, type Project } from './model'

const DB = 'ramani3d'
const STORE = 'autosave'
const KEY = 'current'
const LEGACY = ['ramani3d.v3', 'ramani3d.v2'] as const

export interface Saved { project: Project; step: number }
interface SaveRecord { file: unknown; step: number; savedAt: number }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB is not available'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'))
  })
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = fn(tx.objectStore(STORE))
    tx.oncomplete = () => { db.close(); resolve(req ? req.result : undefined) }
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? new Error('IndexedDB write failed')) }
  }))
}

function fromRecord(d: SaveRecord | undefined): Saved | null {
  if (!d) return null
  try {
    const p = readProject(d.file)
    return p.underlay.image ? { project: p, step: Number(d.step) || 3 } : null
  } catch { return null }
}

/** the legacy localStorage autosave, converted; null if none or unreadable */
function legacy(): { saved: Saved; key: string } | null {
  for (const key of LEGACY) {
    try {
      const s = localStorage.getItem(key)
      if (!s) continue
      const d = JSON.parse(s)
      const file = key === 'ramani3d.v2' ? { app: 'ramani3d', v: 2, project: d.project } : d
      const p = readProject(file)
      if (p.underlay.image) return { saved: { project: p, step: Number(d.step) || 3 }, key }
    } catch { /* unreadable: try the next */ }
  }
  return null
}

function clearLegacy() {
  for (const k of LEGACY) try { localStorage.removeItem(k) } catch { /* ignore */ }
}

/** write the autosave; rejects with a reason a person can read */
export async function save(project: Project, step: number): Promise<void> {
  const rec: SaveRecord = { file: toFile(project), step, savedAt: Date.now() }
  try {
    await run('readwrite', (s) => s.put(rec, KEY))
  } catch (e) {
    const name = (e as DOMException)?.name
    throw new Error(name === 'QuotaExceededError'
      ? 'this browser is out of storage space for autosave'
      : 'this browser blocked autosave (private mode or storage turned off)')
  }
  clearLegacy()
}

/** the last autosave, if any. A legacy one is moved into IndexedDB on first read. */
export async function load(): Promise<Saved | null> {
  let rec: SaveRecord | undefined
  try { rec = await run<SaveRecord>('readonly', (s) => s.get(KEY)) } catch { rec = undefined }
  const cur = fromRecord(rec)
  if (cur) return cur
  const old = legacy()
  if (!old) return null
  try { await save(old.saved.project, old.saved.step) } catch { /* keep it in localStorage then */ }
  return old.saved
}

export async function clear(): Promise<void> {
  try { await run('readwrite', (s) => s.delete(KEY)) } catch { /* nothing to clear */ }
  clearLegacy()
}
