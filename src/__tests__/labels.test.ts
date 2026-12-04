import { describe, expect, it } from 'vitest'
import { interpret } from '../labels'
import type { TextBox } from '../ocr'

const box = (text: string, x = 100, y = 100, w = 80): TextBox => ({ text, x0: x, y0: y, x1: x + w, y1: y + 14, conf: 90 })

describe('labels.interpret', () => {
  it('reads English room names with types', () => {
    const r = interpret([box('MASTER BEDROOM'), box('KITCHEN'), box('EN-SUITE'), box('LIVING ROOM'), box('CORRIDOR 1.2 m wide')])
    expect(r.labels.map((l) => [l.name, l.type])).toEqual([
      ['Master Bedroom', 'bedroom'], ['Kitchen', 'kitchen'], ['En-Suite', 'bath'], ['Living Room', 'living'], ['Corridor', 'corridor'],
    ])
  })
  it('reads Swahili room names', () => {
    const r = interpret([box('SEBULE'), box('JIKO'), box('CHOO'), box('CHUMBA CHA KULALA')])
    expect(r.labels.map((l) => l.type)).toEqual(['living', 'kitchen', 'bath', 'bedroom'])
  })
  it('strips stray punctuation from names', () => {
    expect(interpret([box('- BEDROOM 2')]).labels[0].name).toBe('Bedroom 2')
  })
  it('reads room sizes in metres and millimetres, and mm dimensions', () => {
    const r = interpret([box('5.0 × 4.2 m'), box('3500 x 3000'), box('14000'), box('14 000')])
    expect(r.sizes.map((s) => [s.a, s.b])).toEqual([[5, 4.2], [3.5, 3]])
    expect(r.dims.map((d) => d.m)).toEqual([14, 14])
  })
  it('ignores text that is not a room', () => {
    expect(interpret([box('GROUND FLOOR PLAN'), box('SCALE 1:100')]).labels).toHaveLength(0)
  })
})

describe('labels: dimensions, areas and names inside the building', () => {
  it('reads dimension figures in metres or millimetres', async () => {
    const { dimMetres } = await import('../labels')
    expect(dimMetres('33.00')).toBe(33)
    expect(dimMetres('4,25')).toBe(4.25)
    expect(dimMetres('14000')).toBe(14)
    expect(dimMetres('14 000')).toBe(14)
    expect(dimMetres('1,200')).toBe(1.2)
    expect(dimMetres('3.5m')).toBe(3.5)
    expect(dimMetres('12 m')).toBe(12)
    expect(dimMetres('A-101')).toBeNull()
  })
  it('reads areas, and a name with its area after a dot', () => {
    const r = interpret([box('33.0 m²'), box('PASSAGE · 18.0 m²'), box('9.0 m2')])
    expect(r.areas.map((a) => a.m2)).toEqual([33, 18, 9])
    expect(r.labels.map((l) => l.name)).toEqual(['Passage'])
  })
  it('names any short word inside the building, nothing outside it', () => {
    const inside = { x0: 0, y0: 0, x1: 1000, y1: 1000 }
    const r = interpret([box('COVERED LOGGIA', 200, 200), box('CINEMA ROOM', 400, 400), box('PRIVATE FAMILY VILLA', 100, 1200),
      box('UP', 300, 300), box('20 RISERS', 320, 320), box('DOUBLE HEIGHT', 500, 500), box('VOID OVER FOYER', 520, 520), box('OPEN ABOVE THE LOGGIA', 540, 540), box('GROUND FLOOR PLAN', 300, 600)], { inside })
    expect(r.labels.map((l) => [l.name, l.type])).toEqual([['Covered Loggia', 'other'], ['Cinema Room', 'other']])
  })
  it('drops walls that are really lettering', async () => {
    const { dropTextWalls } = await import('../labels')
    const w = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 6 })
    const walls = [w(0, 0, 500, 0), w(110, 105, 170, 105)]
    expect(dropTextWalls(walls, [box('GROUND FLOOR PLAN', 100, 100, 80)])).toEqual([walls[0]])
  })
})
