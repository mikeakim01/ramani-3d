import { describe, expect, it } from 'vitest'
import { emptyProject, type Project } from '../model'
import { buildBoq, boqCsv, measure } from '../boq/boq'
import { boqPdf } from '../boq/pdf'
import type { Wall } from '../types'

const wall = (id: string, ax: number, ay: number, bx: number, by: number, openings: Wall['openings'] = []): Wall => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2, openings })
/** a 10 × 8 m box (wall centres), 2.8 m walls, a door and a window */
const box = (): Project => {
  const p = emptyProject('Box')
  p.levels[0].wallHeight = 2.8
  p.levels[0].walls = [
    wall('a', 0, 0, 10, 0, [{ id: 'w1', kind: 'window', at: 5, w: 1.2, sill: 0.9, head: 2.1 }]),
    wall('b', 10, 0, 10, 8),
    wall('c', 10, 8, 0, 8, [{ id: 'd1', kind: 'door', at: 5, w: 0.9, head: 2.1 }]),
    wall('d', 0, 8, 0, 0),
  ]
  p.levels[0].labels = [{ id: 'l1', name: 'Living room', type: 'living', p: { x: 5, y: 4 } }]
  return p
}
const openings = 1.2 * 1.2 + 0.9 * 2.1

describe('bill of quantities: measuring', () => {
  it('walls by their centre lines, net of the door and window', () => {
    const m = measure(box())
    expect(Object.values(m.walling).reduce((a, b) => a + b, 0)).toBeCloseTo(36 * 2.8 - openings, 6)
  })
  it('render on the outer faces, plaster on the inner, both less the openings', () => {
    const m = measure(box())
    expect(m.render).toBeCloseTo(36.8 * 2.8 - openings, 6)
    expect(m.plaster).toBeCloseTo(35.2 * 2.8 - openings, 6)
  })
  it('the floor of the room, the gross floor area and the foundations', () => {
    const m = measure(box())
    expect(m.floors).toBeGreaterThan(9.8 * 7.8 * 0.9)
    expect(m.floors).toBeLessThanOrEqual(9.8 * 7.8 + 1e-6)
    expect(m.gfa).toBeCloseTo(10.2 * 8.2, 6)
    expect(m.footingLength).toBeCloseTo(36, 6)
    expect([...m.doors.values()].map((d) => [d.key, d.n])).toEqual([['doorExt', 1]])
    expect([...m.windows.values()][0].area).toBeCloseTo(1.44, 6)
  })
  it('a hipped roof: its sloping area is the plan area over the cosine of the pitch', () => {
    const p = box()
    p.roof = { style: 'hip', pitch: 30 }
    const m = measure(p)
    expect(m.roof.slope).toBeCloseTo(m.roof.plan / Math.cos(Math.PI / 6), 3)
    // eaves all round, at the overhang (10.2 + 0.9 by 8.2 + 0.9, near enough on the roof's 10 cm grid)
    expect(m.roof.eaves).toBeGreaterThan(2 * (11.1 + 9.1) - 0.5)
    expect(m.roof.eaves).toBeLessThan(2 * (11.1 + 9.1) + 0.5)
  })
})

describe('bill of quantities: pricing', () => {
  it('adds preliminaries and contingency, and VAT when asked', () => {
    const b = buildBoq(box())
    expect(b.measured).toBe(b.sections.reduce((t, s) => t + s.total, 0))
    expect(b.prelims).toBe(Math.round(b.measured * 0.05))
    expect(b.total).toBe(b.measured + b.prelims + b.contingency)
    const v = buildBoq(box(), { vat: true })
    expect(v.vat).toBe(Math.round((v.measured + v.prelims + v.contingency) * 0.18))
  })
  it('a dearer bag of cement raises the walling, plaster and concrete, nothing else', () => {
    const a = buildBoq(box()), b = buildBoq(box(), { prices: { cement: 25000 } })
    const rate = (x: typeof a, code: string) => x.sections.flatMap((s) => s.items).find((i) => i.code === code)!.rate
    const walling = (x: typeof a) => x.sections.find((s) => s.id === 'C')!.items[0].rate
    expect(walling(b)).toBeGreaterThan(walling(a))
    expect(rate(b, 'F1')).toBeGreaterThan(rate(a, 'F1'))
    expect(rate(b, 'A2')).toBe(rate(a, 'A2') + Math.round(6.5 * 6500))
    expect(rate(b, 'F6')).toBe(rate(a, 'F6'))
  })
  it('an item can have its own rate', () => {
    const b = buildBoq(box(), { rates: { F6: 50000 } })
    const it = b.sections.flatMap((s) => s.items).find((i) => i.code === 'F6')!
    expect(it.rate).toBe(50000)
    expect(it.own).toBe(true)
    expect(it.amount).toBe(Math.round(it.qty * 50000))
  })
  it('orders materials: blocks, cement bags and more', () => {
    const b = buildBoq(box())
    const blocks = b.materials.find((m) => m.k.startsWith('block'))!
    expect(blocks.qty).toBeGreaterThan(900)
    const cement = b.materials.find((m) => m.k === 'cement')!
    expect(Number.isInteger(cement.qty)).toBe(true)
    expect(b.labour.fundi).toBeGreaterThan(0)
  })
  it('exports a CSV for Excel and a PDF', () => {
    const p = box()
    const b = buildBoq(p)
    const csv = boqCsv(p, b)
    expect(csv.startsWith('﻿Bill of quantities: Box')).toBe(true)
    expect(csv).toContain('Item,Description,Unit,Quantity,Rate (TZS),Amount (TZS)')
    expect(csv).toContain(`TOTAL,,,,${b.total}`)
    const pdf = boqPdf(p, b)
    let txt = ''
    for (const x of pdf.slice(0, 9)) txt += String.fromCharCode(x)
    expect(txt).toBe('%PDF-1.4\n')
  })
})
