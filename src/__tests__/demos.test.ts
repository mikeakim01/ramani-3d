import { describe, expect, it } from 'vitest'
import { DEMOS, demoProject } from '../demos'
import { findRooms, planOfLevel } from '../rooms'
import { stairShape, storeyRise, underlayOf } from '../build/levels'
import { inRoom } from '../geometry'

describe('demo buildings', () => {
  it('has five, each with more than one floor', () => {
    expect(DEMOS).toHaveLength(5)
    for (const d of DEMOS) expect(d.floors.length).toBeGreaterThan(1)
  })
  for (const d of DEMOS) {
    it(`${d.name}: every named room closes, the stairs fit, the front door is set`, () => {
      const p = demoProject(d)
      expect(p.entrance).not.toBeNull()
      p.levels.forEach((lv, li) => {
        const rooms = findRooms(planOfLevel(lv, underlayOf(p, lv)))
        // each name sits in a closed room
        for (const l of lv.labels) expect(rooms.some((r) => inRoom(r, l.p)), `${lv.name}: ${l.name}`).toBe(true)
        // stairs stay inside the building
        for (const st of lv.stairs ?? []) {
          const sh = stairShape(st, storeyRise(p, li))
          for (const c of sh.outline) {
            expect(c.x).toBeGreaterThan(0)
            expect(c.y).toBeGreaterThan(0)
          }
        }
        // openings sit inside their walls
        for (const w of lv.walls) for (const o of w.openings) {
          const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
          expect(o.at - o.w / 2, `${lv.name}: opening in a ${L.toFixed(2)} m wall`).toBeGreaterThanOrEqual(-1e-6)
          expect(o.at + o.w / 2).toBeLessThanOrEqual(L + 1e-6)
        }
      })
    })
  }
})
