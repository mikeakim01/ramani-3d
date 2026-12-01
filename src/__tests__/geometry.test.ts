import { describe, expect, it } from 'vitest'
import { dirOf, inRoom, len, pointAt, projectOnSeg, roomAt, solidPieces, wallBounds } from '../geometry'
import type { Wall } from '../types'

const wall = (ax: number, ay: number, bx: number, by: number, t = 0.2, openings: Wall['openings'] = []): Wall =>
  ({ id: 'w', a: { x: ax, y: ay }, b: { x: bx, y: by }, t, openings })

describe('geometry', () => {
  it('measures and walks along a wall', () => {
    const w = wall(0, 0, 3, 4)
    expect(len(w)).toBe(5)
    expect(dirOf(w)).toEqual({ x: 0.6, y: 0.8 })
    expect(pointAt(w, 5)).toEqual({ x: 3, y: 4 })
    expect(dirOf(wall(1, 1, 1, 1))).toEqual({ x: 0, y: 0 })
  })

  it('projects a point onto a segment, clamped to its ends', () => {
    const r = projectOnSeg({ x: 2, y: 1 }, { x: 0, y: 0 }, { x: 4, y: 0 })
    expect(r).toEqual({ d: 1, s: 2, q: { x: 2, y: 0 } })
    expect(projectOnSeg({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 4, y: 0 }).d).toBe(5)
  })

  it('splits a wall into solid pieces around openings, merging overlaps', () => {
    const w = wall(0, 0, 10, 0, 0.2, [
      { id: 'd', kind: 'door', at: 2, w: 1 },
      { id: 'a', kind: 'window', at: 6, w: 2 },
      { id: 'b', kind: 'window', at: 7, w: 2 },
      { id: 'e', kind: 'door', at: 9.8, w: 1 },
    ])
    expect(solidPieces(w)).toEqual([[0, 1.5], [2.5, 5], [8, 9.3]])
    expect(solidPieces(wall(0, 0, 4, 0))).toEqual([[0, 4]])
  })

  it('bounds walls, with or without their thickness', () => {
    const ws = [wall(0, 0, 4, 0, 0.2), wall(4, 0, 4, 3, 0.3)]
    expect(wallBounds(ws)).toEqual({ x0: 0, y0: 0, x1: 4, y1: 3 })
    expect(wallBounds(ws, true)).toEqual({ x0: -0.2, y0: -0.3, x1: 4.3, y1: 3.3 })
    expect(wallBounds([])).toBeNull()
  })

  it('finds the room under a point', () => {
    const a = { id: 'a', rects: [{ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0, w: 1, h: 1 }] }
    const b = { id: 'b', rects: [{ x: 3, y: 0, w: 2, h: 2 }] }
    expect(inRoom(a, { x: 2.5, y: 0.5 })).toBe(true)
    expect(inRoom(a, { x: 2.5, y: 1.5 })).toBe(false)
    expect(roomAt([a, b], { x: 4, y: 1 })?.id).toBe('b')
    expect(roomAt([a, b], { x: 3, y: 0.5 })?.id).toBe('a')
    expect(roomAt([a, b], { x: 3, y: 0.5 }, (r) => r.id === 'a')?.id).toBe('b')
  })
})
