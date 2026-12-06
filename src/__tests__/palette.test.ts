import { describe, expect, it } from 'vitest'
import { buildBoq } from '../boq/boq'
import { DEMOS, demoProject } from '../demos'
import { PRESETS, FACADES, ROOF_MATS, FLOOR_MATS, chosenFloor } from '../palette'
import { PRICES } from '../boq/prices'

const villa = () => { const p = demoProject(DEMOS[0]); p.finish = undefined; return p }
const codes = (p: ReturnType<typeof villa>) => buildBoq(p).sections.flatMap((s) => s.items)

describe('house colours and materials', () => {
  it('every material has a price', () => {
    const keys = new Set(PRICES.map((p) => p.key))
    for (const f of FACADES) expect(keys.has(f.price), f.id).toBe(true)
    for (const r of ROOF_MATS) expect(keys.has(r.price), r.id).toBe(true)
    for (const f of FLOOR_MATS) if (f.price) expect(keys.has(f.price), f.id).toBe(true)
  })
  it('no palette: the bill is as before (paint, mabati, ceramic tiles)', () => {
    const items = codes(villa())
    expect(items.find((i) => i.description.startsWith('Exterior weathercoat'))).toBeDefined()
    expect(items.find((i) => i.code === 'D2')!.description).toMatch(/gauge 28 roofing sheets/)
    expect(items.some((i) => /stone|brick|clay/i.test(i.description) && i.section === 'F')).toBe(false)
  })
  it('a preset with a feature finish splits the outside walls between the two materials', () => {
    const p = villa()
    const sav = PRESETS.find((x) => x.id === 'savanna')!
    p.palette = { ...sav.p }
    const items = codes(p)
    const tex = items.find((i) => i.description.startsWith('Textured render coat'))!
    const stone = items.find((i) => i.description.startsWith('Natural stone cladding'))!
    expect(tex.qty).toBeGreaterThan(0)
    expect(stone.qty).toBeGreaterThan(0)
    const plain = codes(villa()).find((i) => i.description.startsWith('Exterior weathercoat'))!
    expect(tex.qty + stone.qty).toBeCloseTo(plain.qty, 1)
    expect(items.find((i) => i.code === 'D2')!.description).toMatch(/Clay roof tiles/)
    expect(buildBoq(p).total).toBeGreaterThan(buildBoq(villa()).total)
  })
  it('floors chosen by kind of room and room by room are billed by material', () => {
    const p = villa()
    p.palette = { ...PRESETS[0].p, floors: { living: 'marble', bedroom: 'oak' } }
    const bed = p.levels[1].labels.find((l) => l.name === 'Bedroom 2')!
    bed.floor = 'carpet'
    expect(chosenFloor(p.palette, bed, 'bedroom', bed.name)).toBe('carpet')
    const items = codes(p)
    expect(items.find((i) => i.description.startsWith('Marble floor'))!.qty).toBeGreaterThan(30)
    expect(items.find((i) => i.description.startsWith('Engineered oak'))!.qty).toBeGreaterThan(10)
    expect(items.find((i) => i.description.startsWith('Carpet'))!.qty).toBeGreaterThan(10)
  })
})
