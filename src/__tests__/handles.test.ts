import { describe, expect, it } from 'vitest'
import { lineHandles, zoneCorners, zoneHandles } from '../env/handles'

describe('environment handles', () => {
  it('a line gets a handle per point, one between each pair, and one to move it', () => {
    const h = lineHandles([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }])
    expect(h.filter((x) => x.kind === 'point')).toHaveLength(3)
    expect(h.filter((x) => x.kind === 'insert').map((x) => [x.x, x.y])).toEqual([[5, 0], [10, 5]])
    const m = h.find((x) => x.kind === 'move')!
    // on the line, not on top of a "between" handle
    expect(m.y === 0 || m.x === 10).toBe(true)
    expect(h.some((x) => x.kind === 'insert' && Math.hypot(x.x - m.x, x.y - m.y) < 1)).toBe(false)
  })
  it('a zone gets a move handle in the middle and a size handle on a corner, turned with it', () => {
    const z = { x: 5, y: 5, w: 4, h: 2, rot: Math.PI / 2 }
    const c = zoneCorners(z)
    expect(c[2].x).toBeCloseTo(4)
    expect(c[2].y).toBeCloseTo(7)
    const h = zoneHandles(z)
    expect(h.map((x) => x.kind)).toEqual(['move', 'size'])
    expect(h[1].x).toBeCloseTo(4)
  })
})

describe('environment handles: the move handle never sits on a point', () => {
  it('two equal stretches (the middle falls on the bend)', async () => {
    const { lineHandles } = await import('../env/handles')
    const h = lineHandles([{ x: 0, y: 0 }, { x: 5, y: 3 }, { x: 10, y: 0 }])
    const m = h.find((x) => x.kind === 'move')!
    for (const o of h) if (o !== m) expect(Math.hypot(o.x - m.x, o.y - m.y)).toBeGreaterThan(1)
  })
})
