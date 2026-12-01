import { describe, expect, it } from 'vitest'
import {
  MAX_NEIGHBOURS, addNeighbour, collisions, decodeF32, decodeU8, emptyEnvironment, heightAt, neighbourPlace,
  normaliseEnv, paintGround, sampleXY, sculpt, shapeTerrain, type Rect,
} from '../env/model'
import { readProject, rescale, toFile } from '../model'
import { change, apply, snapshot } from '../history'
import { demoV2 } from './fixtures'

const house: Rect = { x0: 0, y0: 0, x1: 14, y1: 10 }
const keep: Rect = { x0: -1, y0: -1, x1: 15, y1: 11 }
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

describe('environment model', () => {
  it('starts as a flat plot centred on the building, large enough for neighbours', () => {
    const e = emptyEnvironment(house)
    expect(e.terrain.cx).toBe(7)
    expect(e.terrain.cy).toBe(5)
    expect(e.terrain.size).toBeGreaterThanOrEqual(70)
    expect(decodeF32(e.terrain.heights, e.terrain.n ** 2).every((v) => v === 0)).toBe(true)
    expect(decodeU8(e.terrain.paint, e.terrain.m ** 2).length).toBe(e.terrain.m ** 2)
    expect(overlaps(e.settings.plot, house)).toBe(true)
  })

  it('never allows more than three neighbouring houses', () => {
    const e = emptyEnvironment(house)
    for (let i = 0; i < MAX_NEIGHBOURS; i++) expect(addNeighbour(e).ok).toBe(true)
    const r = addNeighbour(e)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/at most 3/)
    expect(e.neighbours.map((n) => n.slot).sort()).toEqual(['behind', 'left', 'right'])
    // a file holding five (or duplicate slots) is cut back to three on open
    const raw = JSON.parse(JSON.stringify(e))
    raw.neighbours.push({ ...raw.neighbours[0], id: 'x1' }, { ...raw.neighbours[1], id: 'x2' })
    expect(normaliseEnv(raw, house)!.neighbours.length).toBe(3)
  })

  it('places neighbours outside the main plot and off the building, whichever way the street faces', () => {
    for (const front of [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }]) {
      const e = emptyEnvironment(house, front)
      addNeighbour(e); addNeighbour(e, 'traditional'); addNeighbour(e, 'villa')
      for (const n of e.neighbours) {
        const p = neighbourPlace(e.settings, n)
        expect(overlaps(p.house, house)).toBe(false)
        expect(overlaps(p.plot, e.settings.plot)).toBe(false)
      }
      expect(collisions(e, house)).toEqual([])
    }
  })

  it('warns when a neighbour is pushed onto the building or another neighbour', () => {
    const e = emptyEnvironment(house)
    const n = addNeighbour(e).neighbour!
    n.distance = -20   // pulls the left plot back over the house
    expect(collisions(e, house).join(' ')).toMatch(/overlaps the main building|inside the main plot/)
  })

  it('keeps the ground under the building at 0 for slopes and raised plots', () => {
    const e = emptyEnvironment(house)
    for (const shape of ['slope', 'raised'] as const) {
      const t = shapeTerrain({ ...e.terrain, shape, slopePct: 10 }, keep)
      for (const [x, y] of [[0, 0], [14, 10], [7, 5], [-1, -1]]) expect(heightAt(t, x, y)).toBeCloseTo(0, 5)
      const far = shapeTerrain({ ...e.terrain, shape, slopePct: 10 }, keep)
      const corner = sampleXY(far, 0, 0)
      expect(Math.abs(heightAt(far, corner.x, corner.y))).toBeGreaterThan(0.3)
    }
  })

  it('sculpts outside the building but not inside it', () => {
    let t = emptyEnvironment(house).terrain
    for (let i = 0; i < 5; i++) t = sculpt(t, keep, 25, 5, 4, 0.5, 'raise')
    expect(heightAt(t, 25, 5)).toBeGreaterThan(1)
    for (let i = 0; i < 5; i++) t = sculpt(t, keep, 7, 5, 6, 1, 'raise')
    expect(heightAt(t, 7, 5)).toBe(0)
    expect(t.shape).toBe('custom')
  })

  it('reads heights bilinearly between samples', () => {
    const e = emptyEnvironment(house)
    const t = shapeTerrain({ ...e.terrain, shape: 'slope', slopePct: 10, slopeDir: 0 }, null)
    // 10 % fall toward +x from the centre line
    expect(heightAt(t, 7 + 10, 5)).toBeCloseTo(-1, 3)
    expect(heightAt(t, 7 + 10.5, 5)).toBeCloseTo(-1.05, 3)
  })

  it('paints ground into cells', () => {
    const t = paintGround(emptyEnvironment(house).terrain, 20, 20, 1, 7)
    const g = decodeU8(t.paint, t.m * t.m)
    expect(g.filter((v) => v === 7).length).toBeGreaterThan(8)
    expect(g.filter((v) => v === 7).length).toBeLessThan(20)
  })
})

describe('environment in the project file', () => {
  const withEnv = () => {
    const p = readProject(demoV2())
    p.environment = emptyEnvironment({ x0: 0, y0: 0, x1: 14, y1: 10 })
    p.environment.objects.push({ id: 't1', asset: 'tree.palm', category: 'tree', name: 'Palm', x: 20, y: 3, lift: 0, rot: 0.5, scale: [1, 1.2, 1], material: null, visible: true })
    addNeighbour(p.environment)
    return p
  }

  it('saves and restores, without touching the building', () => {
    const p = withEnv()
    const back = readProject(JSON.parse(JSON.stringify(toFile(p))))
    expect(back.environment).toEqual(p.environment)
    expect(back.levels).toEqual(p.levels)
  })

  it('old files have no environment and still open the same', () => {
    const p = readProject(demoV2())
    expect(p.environment).toBeUndefined()
    expect('environment' in readProject(JSON.parse(JSON.stringify(toFile(p))))).toBe(false)
  })

  it('moving a tree is a small undoable change that leaves the levels alone', () => {
    const p = withEnv()
    const before = snapshot(p)
    p.environment!.objects[0].x = 25
    const c = change('Move palm', before, snapshot(p))!
    expect(c.redo).toEqual([{ path: ['environment', 'objects', 0, 'x'], value: 25 }])
    apply(p, c.undo)
    expect(p.environment!.objects[0].x).toBe(20)
  })

  it('setting the scale moves the surroundings with the plan but keeps their size', () => {
    const p = withEnv()
    rescale(p, p.underlay.mPerPx * 2, 'test')
    expect(p.environment!.objects[0].x).toBeCloseTo(40)
    expect(p.environment!.objects[0].scale).toEqual([1, 1.2, 1])
  })
})
