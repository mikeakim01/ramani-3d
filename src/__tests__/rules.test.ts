import { describe, expect, it } from 'vitest'
import { emptyProject, type Project } from '../model'
import { checkProject, plotCorners, setbacks, siteOf, buildingLine } from '../rules/rules'
import { buildSheets, defaultSheetOptions } from '../drawing/sheet'
import type { Wall } from '../types'

const wall = (id: string, ax: number, ay: number, bx: number, by: number, openings: Wall['openings'] = []): Wall => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2, openings })
/** a 10 × 8 m house (wall centres) with a living room and a small bedroom behind a wall at x = 7 */
const house = (H = 3.0): Project => {
  const p = emptyProject('House')
  p.levels[0].wallHeight = H
  p.levels[0].walls = [
    wall('a', 0, 0, 10, 0, [{ id: 'w1', kind: 'window', at: 3, w: 1.5, sill: 0.9, head: 2.1 }, { id: 'w2', kind: 'window', at: 8.5, w: 0.6, sill: 0.9, head: 2.1 }]),
    wall('b', 10, 0, 10, 8),
    wall('c', 10, 8, 0, 8, [{ id: 'd1', kind: 'door', at: 5, w: 0.9, head: 2.1 }, { id: 'w3', kind: 'window', at: 8, w: 1.5, sill: 0.9, head: 2.1 }]),
    wall('d', 0, 8, 0, 0, [{ id: 'w4', kind: 'window', at: 2, w: 2, sill: 0.9, head: 2.1 }, { id: 'w5', kind: 'window', at: 6, w: 2, sill: 0.9, head: 2.1 }]),
    wall('e', 7, 0, 7, 3),
    wall('f', 7, 3, 10, 3, [{ id: 'd2', kind: 'door', at: 1.5, w: 0.8, head: 2.1 }]),
  ]
  p.levels[0].labels = [
    { id: 'l1', name: 'Living room', type: 'living', p: { x: 4, y: 5 } },
    { id: 'l2', name: 'Bedroom', type: 'bedroom', p: { x: 8.5, y: 1.5 } },
  ]
  p.site = { width: 16, depth: 20, front: 'down', offsetFront: 6, offsetSide: 3, density: 'high', entered: true }
  return p
}
const find = (p: Project, id: string) => checkProject(p).find((f) => f.id.startsWith(id))!

describe('rule checks', () => {
  it('measures the setbacks from the house (outer wall faces) to each boundary', () => {
    const p = house()
    const sb = setbacks(p, siteOf(p))!
    expect(sb.front).toBeCloseTo(6, 6)
    expect(sb.left).toBeCloseTo(3, 6)
    expect(sb.right).toBeCloseTo(16 - 3 - 10.2, 6)
    expect(sb.rear).toBeCloseTo(20 - 6 - 8.2, 6)
    // the road at the bottom of the plan: the front boundary is below the house
    const c = plotCorners(p, siteOf(p))
    expect(c[0].y).toBeCloseTo(8.1 + 6, 6)
    expect(buildingLine(p, siteOf(p))[0].y).toBeCloseTo(8.1 + 6 - 5, 6)
  })
  it('a plot too narrow fails its side setback (GN 80 reg. 73: 1.5 m)', () => {
    const p = house()
    expect(find(p, 'setback-right').status).toBe('pass')
    p.site!.width = 14
    const f = find(p, 'setback-right')
    expect(f.status).toBe('fail')
    expect(f.cite).toContain('reg. 73')
  })
  it('plot coverage and plot ratio against the planning class', () => {
    const p = house()
    const cov = find(p, 'coverage')
    expect(cov.title).toContain(`${((10.2 * 8.2) / 320 * 100).toFixed(1)}%`)
    expect(cov.status).toBe('pass')
    p.site!.width = 12; p.site!.depth = 11; p.site!.offsetSide = 0.9; p.site!.offsetFront = 1.4
    expect(find(p, 'coverage').status).toBe('fail')
  })
  it('a bedroom under 9 m² fails, and the rooms are 3.0 m high or fail', () => {
    const p = house()
    const bed = checkProject(p).find((f) => f.id.startsWith('area-') && f.title.startsWith('Bedroom'))!
    expect(bed.status).toBe('fail')
    expect(bed.cite).toContain('reg. 75')
    expect(find(p, 'height-').status).toBe('pass')
    expect(find(house(2.8), 'height-').status).toBe('fail')
  })
  it('light and air: windows of an eighth of the floor (reg. 76), a quarter of the walls outside (reg. 72)', () => {
    const p = house()
    const light = checkProject(p).filter((f) => f.id.startsWith('light-'))
    const bedLight = light.find((f) => f.title.startsWith('Bedroom'))!
    // 0.6 × 1.2 = 0.72 m² for a bedroom of about 2.8 × 2.8 = 7.8 m²: under one eighth (0.98)
    expect(bedLight.status).toBe('fail')
    expect(light.find((f) => f.title.startsWith('Living'))!.status).toBe('pass')
    const out = checkProject(p).filter((f) => f.id.startsWith('outside-'))
    expect(out.every((f) => f.status === 'pass')).toBe(true)
  })
  it('the permit set: cover, location and site plans before the plans; sections at 1:50', () => {
    const p = house()
    p.site = { ...p.site, plotNo: '12', block: 'A', area: 'Sinza', council: 'Ubungo Municipal Council' }
    const sheets = buildSheets(p, { ...defaultSheetOptions(p), paper: 'A2', permit: true })
    expect(sheets.map((s) => s.number).slice(0, 4)).toEqual(['A-001', 'A-002', 'A-003', 'A-101'])
    expect(sheets[2].scale).toBe(200)
    expect(sheets.filter((s) => s.number.startsWith('A-3')).every((s) => s.scale === 50)).toBe(true)
  })
})
