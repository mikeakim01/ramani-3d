import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { readProject } from '../model'
import { addFloor, alignToBelow, externalWalls, footprintRings, shiftLevel, stairShape, storeyRise, MAX_RISER, newStair, levelsByHeight } from '../build/levels'

const demo = () => readProject(JSON.parse(fs.readFileSync('tests/fixtures/demo-project-v2.ramani.json', 'utf8')))

describe('floors', () => {
  it('finds the outside walls of the demo house', () => {
    const p = demo()
    const ext = externalWalls(p.levels[0].walls)
    expect(ext.length).toBeGreaterThanOrEqual(4)
    expect(ext.length).toBeLessThan(p.levels[0].walls.length)
  })
  it('adds a first floor above, from the outside walls, doors turned into windows', () => {
    const p = demo()
    const i = addFloor(p, 'outside')
    const lv = p.levels[i]
    expect(lv.name).toBe('First floor')
    expect(lv.elevation).toBeCloseTo(p.levels[0].wallHeight + 0.15, 6)
    expect(lv.walls.length).toBe(externalWalls(p.levels[0].walls).length)
    expect(lv.walls.flatMap((w) => w.openings).every((o) => o.kind === 'window')).toBe(true)
    expect(new Set(lv.walls.map((w) => w.id)).size).toBe(lv.walls.length)
    expect(lv.walls.some((w) => p.levels[0].walls.some((x) => x.id === w.id))).toBe(false)
    expect(levelsByHeight(p)).toEqual([0, 1])
    expect(storeyRise(p, 0)).toBeCloseTo(lv.elevation, 6)
  })
  it('the footprint is the outline with the rooms filled in', () => {
    const p = demo()
    const rings = footprintRings(p.levels[0].walls)
    expect(rings.length).toBe(1)
  })
  it('lines a floor up with the one below by its corners', () => {
    const p = demo()
    const i = addFloor(p, 'all')
    shiftLevel(p.levels[i], 7.3, -2.1)
    const m = alignToBelow(p.levels[i], p.levels[0])
    expect(m.dx).toBeCloseTo(-7.3, 6)
    expect(m.dy).toBeCloseTo(2.1, 6)
    expect(p.levels[i].walls[0].a.x).toBeCloseTo(p.levels[0].walls[0].a.x, 6)
  })
})

describe('stairs', () => {
  it('a straight stair climbs a 2.95 m storey in risers of at most 175 mm', () => {
    const s = stairShape({ ...newStair({ x: 0, y: 0 }, 0), width: 1 }, 2.95)
    expect(s.riser).toBeLessThanOrEqual(MAX_RISER)
    expect(s.risers).toBe(17)
    expect(s.steps.length).toBe(16)
    expect(s.steps[s.steps.length - 1].top).toBeCloseTo(2.95 - s.riser, 6)
    expect(s.length).toBeCloseTo(16 * 0.275, 6)
    // 2R + G in the comfortable range
    expect(2 * s.riser + s.going).toBeGreaterThan(0.55)
    expect(2 * s.riser + s.going).toBeLessThan(0.7)
  })
  it('a U stair has a landing and comes back alongside', () => {
    const s = stairShape({ ...newStair({ x: 0, y: 0 }, 0), kind: 'u', width: 1, turn: 1 }, 2.95)
    expect(s.steps.length).toBe(16)
    const landing = s.steps.find((q) => Math.abs(q.corners[1].x - q.corners[0].x - 1) < 1e-6 && Math.abs(q.corners[3].y - q.corners[0].y) > 2)
    expect(landing).toBeDefined()
    // ends near where it started, one flight-width over
    const end = s.path[s.path.length - 1]
    expect(Math.abs(end.y)).toBeCloseTo(1.1, 6)
    expect(s.length).toBeLessThan(3.5)
  })
})

describe('saving floors', () => {
  it('a saved project keeps its floors, stairs, slabs and per-floor drawings', () => {
    const p = demo()
    const i = addFloor(p, 'outside')
    p.levels[0].stairs = [newStair({ x: 5, y: 6 }, -Math.PI / 2)]
    p.levels[i].slab = 0.2
    p.levels[i].underlay = { ...p.underlay, ox: 0.4, oy: -0.2 }
    const back = readProject(JSON.parse(JSON.stringify({ v: 3, project: p })))
    expect(back.levels).toHaveLength(2)
    expect(back.levels[0].stairs).toEqual(p.levels[0].stairs)
    expect(back.levels[1].slab).toBe(0.2)
    expect(back.levels[1].underlay?.ox).toBe(0.4)
    expect(back.levels[1].elevation).toBeCloseTo(p.levels[1].elevation, 9)
  })
})
