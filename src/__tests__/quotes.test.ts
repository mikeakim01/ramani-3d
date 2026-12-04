import { describe, expect, it } from 'vitest'
import { matchItem, parseCsv, priceIn, readAmount, readReply, readSheet, requestText, type RequestLine } from '../boq/quotes'
import { buildBoq } from '../boq/boq'
import { uncertainty } from '../boq/prices'
import { emptyProject } from '../model'

const lines: RequestLine[] = [{ n: 1, k: 'cement', qty: 512, unit: 'bag' }, { n: 2, k: 'rebar', qty: 2150, unit: 'kg' }, { n: 3, k: 'sheet', qty: 210, unit: 'm²' }, { n: 4, k: 'sand', qty: 60, unit: 'm³' }]

describe('quotes', () => {
  it('a numbered request in Swahili and English', () => {
    const t = requestText(lines, { place: 'Mbweni', from: 'M. Akim' })
    expect(t).toContain('Naomba bei')
    expect(t).toContain('1. Saruji, mfuko wa kilo 50 / Cement, 50 kg bag: 512 mifuko')
    expect(t).toContain('2,150 kilo')
    expect(t).toContain('Mbweni, Dar es Salaam')
  })
  it('reads amounts the way suppliers write them', () => {
    expect(readAmount('18,500')).toBe(18500)
    expect(readAmount('TSh 18,500/=')).toBe(18500)
    expect(readAmount('1.250.000')).toBe(1250000)
    expect(readAmount('18.5k')).toBe(18500)
    expect(readAmount('elfu')).toBeNull()
    expect(priceIn('Saruji 50kg 18,500')).toBe(18500)
    expect(priceIn('Y12 nondo 25000')).toBe(25000)
    expect(priceIn('tani 7 trip = tsh 210,000')).toBe(210000)
  })
  it('reads a reply by its numbers, turning a bar price into a price per kilo', () => {
    const got = readReply('Habari, bei ni hizi:\n1. 18,500\n2) Y12 25,000 kwa nondo\n3 - 23000 per mita\n4. Tsh 45,000/=\nAsante', lines)
    expect(got.map((g) => [g.k, g.rate])).toEqual([['cement', 18500], ['rebar', Math.round(25000 / 10.66)], ['sheet', 23000], ['sand', 45000]])
  })
  it('matches descriptions in English and Swahili', () => {
    expect(matchItem('Twiga cement 42.5R 50kg')).toBe('cement')
    expect(matchItem('Tofali inchi 6')).toBe('block150')
    expect(matchItem('8" hollow block')).toBe('block200')
    expect(matchItem('Bati geji 28 IT5')).toBe('sheet')
    expect(matchItem('Kokoto')).toBe('aggregate')
    expect(matchItem('Vigae vya ukutani 30x60')).toBe('wallTile')
    expect(matchItem('Rangi ya nje 20L weatherguard')).toBe('weathercoat')
    expect(matchItem('Mlango wa chuma')).toBe('doorExt')
    expect(matchItem('Kitu kingine')).toBeNull()
  })
  it('reads a price sheet with a header, in any column order, and a CSV with quotes and semicolons', () => {
    const rows = readSheet(parseCsv('﻿Na;Bidhaa;Kipimo;Bei (TSh)\n1;Saruji Twiga;mfuko;"18,700"\n2;Tofali inchi 6;pcs;1300\n3;Nondo Y16;pcs;45,000\n4;Something else;pcs;99\n'))
    expect(rows.map((r) => [r.k, r.rate])).toEqual([['cement', 18700], ['block150', 1300], ['rebar', Math.round(45000 / 18.96)], [null, 99]])
    const plain = readSheet([['Cement 50kg', 'bag', 19000], ['Sand', 'trip', ''], ['Floor tiles 60x60', 'm2', '32000']])
    expect(plain.map((r) => [r.k, r.rate])).toEqual([['cement', 19000], ['floorTile', 32000]])
  })
})

describe('how sure the total is', () => {
  const box = () => {
    const p = emptyProject('Box')
    const w = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2, openings: [] })
    p.levels[0].walls = [w('a', 0, 0, 10, 0), w('b', 10, 0, 10, 8), w('c', 10, 8, 0, 8), w('d', 0, 8, 0, 0)]
    p.levels[0].labels = [{ id: 'l', name: 'Living room', type: 'living', p: { x: 5, y: 4 } }]
    return p
  }
  it('a quote is surer than an estimate, and an old one less sure', () => {
    expect(uncertainty('sand', undefined, false)).toBe(0.3)
    expect(uncertainty('cement', undefined, false)).toBe(0.15)
    expect(uncertainty('sand', { kind: 'quote', date: new Date().toISOString().slice(0, 10), source: 'x' }, true)).toBe(0.05)
    expect(uncertainty('sand', { kind: 'quote', date: '2020-01-01', source: 'x' }, true)).toBeCloseTo(0.25, 6)
  })
  it('the total lies in the range, and quotes narrow it', () => {
    const a = buildBoq(box())
    expect(a.range.low).toBeLessThan(a.total)
    expect(a.range.high).toBeGreaterThan(a.total)
    expect(a.sources.quote).toBe(0)
    const d = new Date().toISOString().slice(0, 10)
    const info = Object.fromEntries((['cement', 'sand', 'aggregate', 'block150', 'block200', 'floorTile'] as const).map((k) => [k, { kind: 'quote' as const, date: d, source: 'Shop' }]))
    const b = buildBoq(box(), { prices: { cement: 18500, sand: 45000, aggregate: 65000, block150: 1350, block200: 1700, floorTile: 25000 }, priceInfo: info })
    expect(b.total).toBe(a.total)
    expect(b.sources.quote).toBeGreaterThan(0.2)
    expect(b.range.high - b.range.low).toBeLessThan(a.range.high - a.range.low)
  })
})
