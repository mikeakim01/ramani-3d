import { describe, expect, it } from 'vitest'
import { emptyProject, fromPx, level, readProject, rescale, toFile, toPx } from '../model'
import type { Project as PlanPx } from '../types'
import { demoV2 } from './fixtures'

describe('v2 → v3 migration', () => {
  const v2 = demoV2()
  const px = v2.project as unknown as PlanPx
  const p = readProject(v2)
  const lv = level(p)

  it('opens a v2 file as v3 in metres', () => {
    expect(p.version).toBe(3)
    expect(p.underlay.mPerPx).toBe(px.scale)
    expect(p.underlay.w).toBe(px.imgW)
    expect(lv.walls).toHaveLength(px.walls.length)
    expect(lv.labels).toHaveLength(px.labels.length)
  })
  it('keeps every id and the entrance', () => {
    expect(lv.walls.map((w) => w.id)).toEqual(px.walls.map((w) => w.id))
    expect(lv.walls.flatMap((w) => w.openings.map((o) => o.id))).toEqual(px.walls.flatMap((w) => w.openings.map((o) => o.id)))
    expect(p.entrance).toEqual(px.entrance)
  })
  it('converts lengths with the scale (the demo house is 14 × 10 m)', () => {
    const xs = lv.walls.flatMap((w) => [w.a.x, w.b.x]), ys = lv.walls.flatMap((w) => [w.a.y, w.b.y])
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(14, 1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(10, 1)
    const w0 = px.walls[0], m0 = lv.walls[0]
    expect(m0.t).toBeCloseTo(w0.t * px.scale, 9)
    expect(m0.openings[0]?.w ?? 0).toBeCloseTo((w0.openings[0]?.w ?? 0) * px.scale, 9)
  })
  it('keeps real-world heights unscaled', () => {
    expect(lv.wallHeight).toBe(px.wallHeight)
  })
  it('round-trips back to the same pixels', () => {
    const back = toPx(p)
    back.walls.forEach((w, i) => {
      expect(w.a.x).toBeCloseTo(px.walls[i].a.x, 6)
      expect(w.b.y).toBeCloseTo(px.walls[i].b.y, 6)
      expect(w.t).toBeCloseTo(px.walls[i].t, 6)
    })
  })
  it('saves as v3 and reads back unchanged', () => {
    const again = readProject(JSON.parse(JSON.stringify(toFile(p))))
    expect(again).toEqual(p)
  })
  it('rejects files that are not projects', () => {
    expect(() => readProject({ hello: 1 })).toThrow()
    expect(() => readProject({ app: 'ramani3d', v: 2, project: { walls: 'x' } })).toThrow()
  })
})

describe('rescale', () => {
  it('stretches plan lengths with the drawing and leaves heights alone', () => {
    const p = fromPx({ name: 't', image: null, imgW: 100, imgH: 100, scale: 0.02, scaleNote: '', wallHeight: 2.7, entrance: null,
      labels: [{ id: 'l', name: 'Room', type: 'other', p: { x: 50, y: 50 } }],
      walls: [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, t: 10, openings: [{ id: 'o', kind: 'window', at: 50, w: 20, sill: 0.9, head: 2.1 }] }] })
    rescale(p, 0.04, 'measured')
    const w = level(p).walls[0]
    expect(w.b.x).toBeCloseTo(4, 9)
    expect(w.t).toBeCloseTo(0.4, 9)
    expect(w.openings[0].w).toBeCloseTo(0.8, 9)
    expect(w.openings[0].sill).toBe(0.9)
    expect(level(p).labels[0].p.x).toBeCloseTo(2, 9)
    expect(level(p).wallHeight).toBe(2.7)
    expect(p.underlay.mPerPx).toBe(0.04)
  })
  it('an empty project has one level', () => {
    expect(emptyProject().levels).toHaveLength(1)
  })
})
