import { describe, expect, it } from 'vitest'
import { exteriorDoors, findRooms } from '../rooms'
import type { Project } from '../types'
import { demoV2 } from './fixtures'

const demo = () => demoV2().project as unknown as Project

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
    const p = demo()
    const doors = exteriorDoors(p)
    expect(doors.length).toBeGreaterThanOrEqual(1)
    expect(doors.some((d) => d.openingId === p.entrance?.openingId)).toBe(true)
  })
})
