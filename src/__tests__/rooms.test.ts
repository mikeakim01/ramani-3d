import { describe, expect, it } from 'vitest'
import { exteriorDoors, findRooms, planOfLevel, planOfPx } from '../rooms'
import { level, readProject } from '../model'
import type { Project } from '../types'
import { demoV2 } from './fixtures'

const demoPx = () => demoV2().project as unknown as Project
const demo = () => planOfPx(demoPx())

describe('rooms on the demo house (v2 baseline)', () => {
  it('finds the closed rooms with their names', () => {
    const rooms = findRooms(demo())
    expect(rooms.map((r) => r.name).sort()).toEqual(['Bath', 'Bedroom 1', 'Bedroom 2', 'Kitchen + Dining', 'Living room', 'Store'])
  })
  it('measures room areas in square metres', () => {
    const area = Object.fromEntries(findRooms(demo()).map((r) => [r.name, Math.round(r.area * 10) / 10]))
    expect(area['Bedroom 1']).toBeCloseTo(21.7, 0)
    expect(area['Bath']).toBeCloseTo(5.0, 0)
    // the whole house is 14 × 10 m: rooms can't add up to more
    expect(Object.values(area).reduce((a, b) => a + b, 0)).toBeLessThan(140)
  })
  it('offers the outside doors as entrance candidates', () => {
    const doors = exteriorDoors(demo())
    expect(doors.length).toBeGreaterThanOrEqual(1)
    expect(doors.some((d) => d.openingId === demoPx().entrance?.openingId)).toBe(true)
  })
})

describe('rooms on the migrated (metre) model match the pixel plan', () => {
  const p = readProject(demoV2())
  const metric = findRooms(planOfLevel(level(p), p.underlay))
  const px = findRooms(demo())
  it('same rooms, same areas', () => {
    expect(metric.map((r) => r.name)).toEqual(px.map((r) => r.name))
    metric.forEach((r, i) => expect(r.area).toBeCloseTo(px[i].area, 6))
  })
  it('room geometry comes out in metres', () => {
    const b1 = metric.find((r) => r.name === 'Bedroom 1')!
    expect(b1.bbox.x1 - b1.bbox.x0).toBeGreaterThan(3)
    expect(b1.bbox.x1 - b1.bbox.x0).toBeLessThan(7)
  })
  it('named rooms keep a stable id (from their label)', () => {
    const again = findRooms(planOfLevel(level(p), p.underlay))
    expect(again.find((r) => r.name === 'Bath')!.id).toBe(metric.find((r) => r.name === 'Bath')!.id)
    expect(metric.find((r) => r.name === 'Bath')!.id).toMatch(/^room-/)
  })
  it('the same entrance candidates', () => {
    expect(exteriorDoors(planOfLevel(level(p), p.underlay)).map((d) => d.openingId).sort()).toEqual(exteriorDoors(demo()).map((d) => d.openingId).sort())
  })
})
