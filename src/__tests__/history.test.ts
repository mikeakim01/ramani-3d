import { describe, expect, it } from 'vitest'
import { apply, change, diff } from '../history'
import { level, readProject } from '../model'
import { createProjectStore } from '../store'
import { demoV2 } from './fixtures'

describe('diff / apply', () => {
  it('records only what changed inside id-keyed arrays', () => {
    const a = { walls: [{ id: 'w1', t: 1 }, { id: 'w2', t: 2 }] }
    const b = { walls: [{ id: 'w1', t: 1 }, { id: 'w2', t: 3 }] }
    expect(diff(a, b)).toEqual([{ path: ['walls', 1, 't'], value: 3 }])
  })
  it('records an added or removed item as the whole array', () => {
    const p = diff({ walls: [{ id: 'a' }] }, { walls: [{ id: 'a' }, { id: 'b' }] })
    expect(p).toHaveLength(1)
    expect(p[0].path).toEqual(['walls'])
  })
  it('round-trips: apply(redo) then apply(undo)', () => {
    const before = { x: 1, o: { y: [1, 2], z: 'k' }, gone: true }
    const after = { x: 2, o: { y: [1, 5], z: 'k' }, added: { deep: 1 } }
    const c = change('edit', before, after)!
    const t = structuredClone(before)
    apply(t, c.redo)
    expect(t).toEqual(after)
    apply(t, c.undo)
    expect(t).toEqual(before)
  })
  it('never records the drawing', () => {
    expect(diff({ underlay: { image: null, mPerPx: 1 } }, { underlay: { image: 'data:…', mPerPx: 1 } })).toEqual([])
  })
  it('no change → null', () => {
    expect(change('x', { a: 1 }, { a: 1 })).toBeNull()
  })
})

describe('project store', () => {
  const fresh = () => {
    const s = createProjectStore()
    s.load(readProject(demoV2()))
    return s
  }
  it('commits a labelled change and undoes / redoes it', () => {
    const s = fresh()
    const w = level(s.project).walls[0]
    const t0 = w.t
    w.t = 0.3
    expect(s.commit('Change thickness')).toBe(true)
    expect(s.canUndo).toBe(true)
    expect(s.undo()).toBe('Change thickness')
    expect(level(s.project).walls[0].t).toBe(t0)
    expect(s.redo()).toBe('Change thickness')
    expect(level(s.project).walls[0].t).toBe(0.3)
  })
  it('a wall edit stores a small change, not the whole model', () => {
    const s = fresh()
    level(s.project).walls[3].a.x += 0.5
    s.commit('Move wall end')
    const c = s.store.getState().past[0]
    expect(c.redo).toHaveLength(1)
    expect(JSON.stringify(c).length).toBeLessThan(200)
  })
  it('adding and deleting walls undo cleanly', () => {
    const s = fresh()
    const lv = level(s.project)
    const n = lv.walls.length
    lv.walls.push({ id: 'new', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, t: 0.2, openings: [] })
    s.commit('Draw wall')
    level(s.project).walls = level(s.project).walls.filter((w) => w.id !== 'new')
    s.commit('Delete wall')
    expect(level(s.project).walls).toHaveLength(n)
    s.undo()
    expect(level(s.project).walls).toHaveLength(n + 1)
    s.undo()
    expect(level(s.project).walls).toHaveLength(n)
    expect(s.canUndo).toBe(false)
  })
  it('a new edit clears redo; commit with no change records nothing', () => {
    const s = fresh()
    level(s.project).wallHeight = 3
    s.commit('Wall height')
    s.undo()
    expect(s.canRedo).toBe(true)
    level(s.project).wallHeight = 3.3
    s.commit('Wall height')
    expect(s.canRedo).toBe(false)
    expect(s.commit('Nothing')).toBe(false)
    expect(s.store.getState().past).toHaveLength(1)
  })
  it('keeps the drawing through undo', () => {
    const s = fresh()
    const img = s.project.underlay.image
    level(s.project).walls.pop()
    s.commit('Delete wall')
    s.undo()
    expect(s.project.underlay.image).toBe(img)
  })
})
