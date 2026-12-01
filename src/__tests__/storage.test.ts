import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import * as storage from '../storage'
import { readProject } from '../model'
import { demoV2 } from './fixtures'

// a minimal localStorage for the legacy-migration path
class Mem {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
}

const g = globalThis as unknown as { indexedDB?: IDBFactory; localStorage: Mem }
beforeEach(() => {
  g.indexedDB = new IDBFactory()
  g.localStorage = new Mem()
})

const project = () => readProject(demoV2())

describe('autosave (IndexedDB)', () => {
  it('has nothing to resume at first', async () => {
    expect(await storage.load()).toBeNull()
  })

  it('saves and resumes the plan with its drawing and step', async () => {
    const p = project()
    await storage.save(p, 5)
    const d = await storage.load()
    expect(d?.step).toBe(5)
    expect(d?.project.levels[0].walls.length).toBe(p.levels[0].walls.length)
    expect(d?.project.underlay.image).toBe(p.underlay.image)
  })

  it('keeps plans far larger than the old 4.5 MB localStorage limit', async () => {
    const p = project()
    p.underlay.image = 'data:image/png;base64,' + 'A'.repeat(8_000_000)
    await storage.save(p, 4)
    expect((await storage.load())?.project.underlay.image?.length).toBe(p.underlay.image.length)
  })

  it('moves an old v2 localStorage autosave into IndexedDB and removes it', async () => {
    const v2 = demoV2()
    localStorage.setItem('ramani3d.v2', JSON.stringify({ project: v2.project, step: 4 }))
    const d = await storage.load()
    expect(d?.project.version).toBe(3)
    expect(d?.project.levels[0].walls.length).toBe((v2.project.walls as unknown[]).length)
    expect(localStorage.getItem('ramani3d.v2')).toBeNull()
    localStorage.setItem('ramani3d.v2', 'garbage') // IndexedDB copy now wins
    expect((await storage.load())?.step).toBe(4)
  })

  it('reports a readable reason when the browser refuses to store', async () => {
    g.indexedDB = undefined
    await expect(storage.save(project(), 3)).rejects.toThrow(/blocked autosave/)
  })

  it('clear() forgets the autosave', async () => {
    await storage.save(project(), 3)
    await storage.clear()
    expect(await storage.load()).toBeNull()
  })
})
