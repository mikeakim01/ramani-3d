/**
 * Environment assets that come from model files rather than code.
 *
 * A catalogue entry's `file` is "<file>.glb#<part>": one GLB can hold several assets
 * (the storage racks are five parts of one 130 KB file). Each part is a mesh already in
 * metres, standing on y = 0, centred, with its front facing +Z.
 *
 * Files load on first use and are shared: every placed copy reuses the same geometry, so
 * placing fifty racks costs fifty draw calls, not fifty downloads. Until a file arrives the
 * scene shows a light outline box of the asset's size; when it arrives, `onFileReady`
 * listeners (the scene, the thumbnails) rebuild what they showed.
 */
import * as THREE from 'three'
import racksUrl from './assets/storage-racks.glb?url'

/** bundled model files: Vite gives each a hashed URL (or inlines it in the one-file build) */
const URLS: Record<string, string> = {
  'storage-racks.glb': racksUrl,
}

type Entry = { state: 'loading' | 'ready' | 'failed'; parts: Map<string, THREE.BufferGeometry>; promise: Promise<void> }
const files = new Map<string, Entry>()
const listeners = new Set<(file: string) => void>()

export function splitFile(ref: string): { file: string; part: string } {
  const i = ref.indexOf('#')
  return i < 0 ? { file: ref, part: '' } : { file: ref.slice(0, i), part: ref.slice(i + 1) }
}

/** called with the file's name when it has loaded (or failed) */
export function onFileReady(fn: (file: string) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Start loading a file (once); resolves when it is ready or has failed. */
export function loadFile(ref: string): Promise<void> {
  const { file } = splitFile(ref)
  const known = files.get(file)
  if (known) return known.promise
  const entry: Entry = { state: 'loading', parts: new Map(), promise: Promise.resolve() }
  entry.promise = (async () => {
    try {
      const url = URLS[file]
      if (!url) throw new Error(`unknown model file ${file}`)
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
      const gltf = await new GLTFLoader().loadAsync(url)
      gltf.scene.updateMatrixWorld(true)
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld)
        g.computeBoundingBox()
        g.computeBoundingSphere()
        entry.parts.set(m.name, g)
        m.geometry.dispose()
      })
      entry.state = 'ready'
    } catch (e) {
      console.warn('[ramani] model file did not load:', file, e)
      entry.state = 'failed'
    }
    for (const fn of listeners) fn(file)
  })()
  files.set(file, entry)
  return entry.promise
}

export function fileState(ref: string): 'idle' | Entry['state'] {
  return files.get(splitFile(ref).file)?.state ?? 'idle'
}

/** the shared geometry of a part, or null while it loads (or if it failed) */
export function partGeometry(ref: string): THREE.BufferGeometry | null {
  const { file, part } = splitFile(ref)
  const e = files.get(file)
  if (!e) { void loadFile(ref); return null }
  return e.state === 'ready' ? e.parts.get(part) ?? null : null
}

/** test hook: put geometry in place without a download */
export function _setPart(ref: string, g: THREE.BufferGeometry) {
  const { file, part } = splitFile(ref)
  const e = files.get(file) ?? { state: 'ready' as const, parts: new Map(), promise: Promise.resolve() }
  e.state = 'ready'
  e.parts.set(part, g)
  files.set(file, e)
}
