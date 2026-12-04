import { describe, expect, it } from 'vitest'
import { maskBoxes, wallsTouchText } from '../textmask'
import type { Wall } from '../types'

const wall = (ax: number, ay: number, bx: number, by: number, t = 8): Wall => ({ id: 'w', a: { x: ax, y: ay }, b: { x: bx, y: by }, t, openings: [] })
const text = (s: string, x0: number, y0: number, x1: number, y1: number) => ({ text: s, x0, y0, x1, y1, conf: 100 })

describe('textmask', () => {
  it('masks lettering but not text a long wall runs straight through', () => {
    const walls = [wall(0, 100, 1000, 100)]
    const boxes = maskBoxes([text('TITLE', 400, 300, 500, 320), text('NOTE', 450, 92, 520, 108)], walls)
    expect(boxes).toHaveLength(1)
    expect(boxes[0].y0).toBeLessThan(300)
  })
  it('knows when a wall touches the text', () => {
    const boxes = [{ x0: 400, y0: 300, x1: 500, y1: 320 }]
    expect(wallsTouchText([wall(0, 100, 1000, 100)], boxes)).toBe(false)
    expect(wallsTouchText([wall(420, 305, 480, 305)], boxes)).toBe(true)
  })
})
