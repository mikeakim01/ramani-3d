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
    expect(r.dims.map((d) => d.mm)).toEqual([14000, 14000])
  })
  it('ignores text that is not a room', () => {
    expect(interpret([box('GROUND FLOOR PLAN'), box('SCALE 1:100')]).labels).toHaveLength(0)
  })
})
