import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { unzlibSync } from 'fflate'
import { readProject, type Project } from '../model'
import { planDrawing, wallOutlines } from '../drawing/plan'
import { buildSheets, defaultSheetOptions, fitScale, sheetsPdf, PAPERS } from '../drawing/sheet'
import { dxfBytes, planDxf } from '../drawing/dxf'
import { textWidth } from '../drawing/pdf'
import type { Wall } from '../types'
import { addFloor, footprintRings, newStair, stairShape, stairsOnPlan, storeyRise } from '../build/levels'

const demo = (): Project => readProject(JSON.parse(fs.readFileSync('tests/fixtures/demo-project-v2.ramani.json', 'utf8')))
const wall = (id: string, ax: number, ay: number, bx: number, by: number, t = 0.2, openings: Wall['openings'] = []): Wall => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t, openings })
const area = (ring: { x: number; y: number }[]) => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p.x * q.y - q.x * p.y }, 0) / 2)

describe('drawing geometry', () => {
  it('a closed square of walls is one clean outline with one hole, corners filled', () => {
    const ws = [wall('a', 0, 0, 4, 0), wall('b', 4, 0, 4, 3), wall('c', 4, 3, 0, 3), wall('d', 0, 3, 0, 0)]
    const out = wallOutlines(ws)
    expect(out).toHaveLength(1)
    expect(out[0]).toHaveLength(2)
    // outer 4.2 × 3.2, inner 3.8 × 2.8
    const areas = out[0].map(area).sort((a, b) => b - a)
    expect(areas[0]).toBeCloseTo(4.2 * 3.2, 6)
    expect(areas[1]).toBeCloseTo(3.8 * 2.8, 6)
  })
  it('a door or window leaves a gap in the outline', () => {
    const ws = [wall('a', 0, 0, 4, 0, 0.2, [{ id: 'o', kind: 'door', at: 2, w: 0.9 }])]
    const out = wallOutlines(ws)
    expect(out).toHaveLength(2)
    expect(out.map((p) => area(p[0])).reduce((a, b) => a + b)).toBeCloseTo((4 - 0.9) * 0.2, 6)
  })
  it('dimensions the demo house: 14240 × 10240 overall, and a door swing per leaf', () => {
    const p = demo()
    const d = planDrawing(p.levels[0], p.underlay, { scale: 100 })
    const figs = d.texts.filter((t) => t.layer === 'dim').map((t) => t.text)
    expect(figs).toContain('14240')
    expect(figs).toContain('10240')
    expect((d.building.x1 - d.building.x0) * 1000).toBeCloseTo(14240, 0)
    const doors = p.levels[0].walls.flatMap((w) => w.openings).filter((o) => o.kind === 'door')
    expect(d.arcs.length).toBeGreaterThanOrEqual(doors.length)
    expect(d.texts.some((t) => t.text === 'LIVING ROOM')).toBe(true)
    expect(d.texts.some((t) => /^\d+\.\d m²$/.test(t.text))).toBe(true)
  })
})

describe('PDF sheets', () => {
  it('fits the demo on A3 at 1:100 and on A4 at 1:200', () => {
    const p = demo()
    expect(fitScale(p, 0, defaultSheetOptions(p)).scale).toBe(100)
    expect(fitScale(p, 0, { ...defaultSheetOptions(p), paper: 'A4' }).scale).toBe(200)
  })
  it('is a valid PDF, one A3 page per floor, true to scale', () => {
    const p = demo()
    p.levels.push({ ...p.levels[0], id: 'lv2', name: 'First floor' })
    const o = { ...defaultSheetOptions(p), client: 'Mr & Mrs (Test)', elevations: false, sections: false }
    const bytes = sheetsPdf(p, o)
    // one character per byte (TextDecoder's latin1 is really Windows-1252)
    let txt = ''
    for (const b of bytes) txt += String.fromCharCode(b)
    expect(txt.startsWith('%PDF-1.4')).toBe(true)
    expect(txt.trimEnd().endsWith('%%EOF')).toBe(true)
    expect((txt.match(/\/Type \/Page\b/g) ?? []).length).toBe(2)
    const [w, h] = PAPERS.A3
    expect(txt).toContain(`/MediaBox [0 0 ${(Math.round(w * 72 / 25.4 * 1000) / 1000)} ${(Math.round(h * 72 / 25.4 * 1000) / 1000)}]`)
    // every object offset in the cross-reference table points at "n 0 obj"
    const xref = Number(txt.match(/startxref\n(\d+)/)![1])
    const rows = txt.slice(xref).split('\n').slice(3).filter((l) => / 00000 n /.test(l))
    rows.forEach((r, i) => expect(txt.slice(Number(r.slice(0, 10)), Number(r.slice(0, 10)) + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)))
    // the page content: drawn in mm (scaled to points once), with the client's name escaped
    const m = txt.match(/stream\n([\s\S]*?)\nendstream/g)!
    const content = new TextDecoder('latin1').decode(unzlibSync(new Uint8Array([...m[0].slice(7, -10)].map((c) => c.charCodeAt(0)))))
    expect(content.startsWith('2.835 0 0 -2.835 0')).toBe(true)
    expect(content).toContain('(Mr & Mrs \\(Test\\))')
    expect(content).toContain('(14240)')
  })
  it('places the plan at the scale it says: 14.24 m at 1:100 is 142.4 mm of wall on paper', () => {
    const p = demo()
    const s = buildSheets(p, defaultSheetOptions(p))[0]
    expect(s.scale).toBe(100)
    // the filled wall shapes (the north arrow's halves are triangles): their x-extent in mm
    const xs = s.page.ops.filter((op) => op.endsWith(' B*')).flatMap((path) => {
      const q = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]/g)].map((m) => Number(m[1]))
      return q.length >= 4 ? q : []
    })
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(142.4, 0)
  })
  it('measures Helvetica like the PDF does', () => {
    expect(textWidth('0')).toBeCloseTo(0.556, 3)
    expect(textWidth('WALL', true)).toBeCloseTo((944 + 722 + 611 + 611) / 1000, 3)
  })
})

describe('DXF for CAD', () => {
  it('is R12 in millimetres with the standard layers, walls as closed polylines', () => {
    const p = demo()
    const s = planDxf(p, { scale: 100, dims: true, rooms: true, areas: true, levels: [] })
    expect(s).toContain('AC1009')
    for (const l of ['A-WALL', 'A-DOOR', 'A-GLAZ', 'A-AREA-IDEN', 'A-ANNO-DIMS', 'A-ANNO-TTLB']) expect(s).toContain(`\r\n${l}\r\n`)
    const lines = s.split('\r\n')
    const xs: number[] = []
    for (let i = 0; i < lines.length - 3; i++) if (lines[i].trim() === '0' && lines[i + 1] === 'VERTEX') xs.push(Number(lines[i + 5]))
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(14240, 0)
    expect(s.trimEnd().endsWith('EOF')).toBe(true)
    // m² survives as Windows-1252
    const b = dxfBytes('m²')
    expect([...b]).toEqual([0x6d, 0xb2])
  })
})

describe('placed dimensions', () => {
  it('appear on the drawing with their length in mm, the figure upright', () => {
    const p = demo()
    const lv = p.levels[0]
    lv.dims = [{ id: 'd1', a: { x: 1, y: 1 }, b: { x: 1, y: 4.25 }, off: -0.6 }, { id: 'd2', a: { x: 6, y: 2 }, b: { x: 2, y: 2 }, off: 0.5 }]
    const d = planDrawing(lv, p.underlay, { scale: 100 })
    const t1 = d.texts.find((t) => t.text === '3250')!, t2 = d.texts.find((t) => t.text === '4000')!
    expect(t1).toBeDefined()
    expect(t2).toBeDefined()
    // never upside down
    for (const t of [t1, t2]) expect(Math.abs(t.rot ?? 0)).toBeLessThanOrEqual(Math.PI / 2 + 1e-6)
    // the dimension line sits 0.6 m to the side of the measured points
    expect(d.lines.some((l) => l.layer === 'dim' && Math.abs(l.a.x - 1.6) < 1e-6 && Math.abs(l.b.x - 1.6) < 1e-6)).toBe(true)
  })
})

describe('IFC for BIM', () => {
  it('is IFC4 with a storey, walls with layer sets, openings filled by doors and windows, a slab and spaces', async () => {
    const { projectIfc, ifcGuid } = await import('../drawing/ifc')
    const p = demo()
    const s = projectIfc(p, { project: 'Demo’s house', now: new Date('2026-12-04T12:00:00Z') })
    expect(s.startsWith('ISO-10303-21;')).toBe(true)
    expect(s).toContain("FILE_SCHEMA(('IFC4'));")
    const count = (t: string) => (s.match(new RegExp(`=${t}\\(`, 'g')) ?? []).length
    const ops = p.levels[0].walls.flatMap((w) => w.openings)
    expect(count('IFCBUILDINGSTOREY')).toBe(1)
    expect(count('IFCWALL')).toBe(p.levels[0].walls.length)
    expect(count('IFCOPENINGELEMENT')).toBe(ops.length)
    expect(count('IFCRELVOIDSELEMENT')).toBe(ops.length)
    expect(count('IFCDOOR') + count('IFCWINDOW')).toBe(ops.length)
    expect(count('IFCSLAB')).toBe(1)
    expect(count('IFCSPACE')).toBeGreaterThan(3)
    expect(count('IFCMATERIALLAYERSETUSAGE')).toBeGreaterThan(0)
    // non-ASCII names are escaped for STEP
    expect(s).toContain("'Demo\\X2\\2019\\X0\\s house'")
    // entity numbers are unique and referenced ones exist
    const ids = new Set([...s.matchAll(/^#(\d+)=/gm)].map((m) => m[1]))
    for (const m of s.matchAll(/#(\d+)(?!=)/g)) expect(ids.has(m[1])).toBe(true)
    expect(ifcGuid()).toMatch(/^[0-9A-Za-z_$]{22}$/)
  })
})

describe('stairs on the drawings', () => {
  const twoFloors = () => {
    const p = demo()
    const i = addFloor(p, 'outside')
    const b = p.levels[0].walls.length ? footprintRings(p.levels[0].walls)[0] : []
    const cx = b.reduce((a, q) => a + q.x, 0) / b.length, cy = b.reduce((a, q) => a + q.y, 0) / b.length
    p.levels[0].stairs = [newStair({ x: cx, y: cy }, -Math.PI / 2)]
    return { p, up: i }
  }
  it('draws UP on the floor it starts from and DN, dashed, on the floor it reaches', () => {
    const { p, up } = twoFloors()
    const lo = planDrawing(p.levels[0], p.underlay, { scale: 100, stairs: stairsOnPlan(p, 0) })
    const hi = planDrawing(p.levels[up], p.underlay, { scale: 100, stairs: stairsOnPlan(p, up) })
    expect(lo.texts.some((t) => t.layer === 'stair' && t.text === 'UP')).toBe(true)
    expect(hi.texts.some((t) => t.layer === 'stair' && t.text === 'DN')).toBe(true)
    const sh = stairShape(p.levels[0].stairs![0], storeyRise(p, 0))
    // a line per riser (less the top one, which is the outline)
    expect(lo.lines.filter((l) => l.layer === 'stair' && l.weight === 'thin').length).toBe(sh.steps.length)
    expect(hi.lines.filter((l) => l.layer === 'stair' && l.dash).length).toBeGreaterThan(sh.steps.length)
    const dxf = new TextDecoder().decode(dxfBytes(planDxf(p, { scale: 100, levels: [], dims: true, rooms: true, areas: true })))
    expect(dxf).toContain('A-FLOR-STRS')
  })
  it('puts the stair in the IFC, and a hole for it in the slab above', async () => {
    const { projectIfc } = await import('../drawing/ifc')
    const { p } = twoFloors()
    const ifc = projectIfc(p, { project: 'Two floors', now: new Date('2026-12-04T10:00:00Z') })
    expect(ifc).toMatch(/IFCSTAIR\([^)]*\.STRAIGHT_RUN_STAIR\.\)/)
    expect(ifc).toContain('IFCARBITRARYPROFILEDEFWITHVOIDS')
    expect((ifc.match(/IFCBUILDINGSTOREY\(/g) ?? []).length).toBe(2)
  })
})

describe('elevations, sections and the roof plan', () => {
  const house = (roof: 'none' | 'hip' | 'gable' | 'flat' = 'hip') => {
    const p = demo()
    addFloor(p, 'outside')
    p.levels[0].stairs = [{ ...newStair({ x: 9.4, y: 5.6 }, 0), kind: 'u', turn: 1 }]
    p.roof = { style: roof }
    return p
  }
  const span = (d: { lines: { a: { x: number }; b: { x: number }; layer: string; weight: string }[] }) => {
    const xs = d.lines.filter((l) => l.layer === 'wall' && l.weight === 'medium').flatMap((l) => [l.a.x, l.b.x])
    return Math.max(...xs) - Math.min(...xs)
  }
  it('an elevation is as wide as the house, with the floor levels marked', async () => {
    const { elevationDrawing } = await import('../drawing/views')
    const p = house('none')
    const s = elevationDrawing(p, 'down', { scale: 100, north: 0 })
    expect(s.title).toBe('SOUTH ELEVATION')
    expect(span(s)).toBeCloseTo(14.24, 2)
    const e = elevationDrawing(p, 'right', { scale: 100, north: 0 })
    expect(e.title).toBe('EAST ELEVATION')
    expect(span(e)).toBeCloseTo(10.24, 2)
    const levels = s.texts.filter((t) => t.layer === 'dim').map((t) => t.text)
    expect(levels).toEqual(expect.arrayContaining(['±0.000', '+2.950', '+5.750']))
    // turning the north arrow renames the sides: north to the right puts east at the bottom
    expect(elevationDrawing(p, 'down', { scale: 100, north: 90 }).title).toBe('EAST ELEVATION')
  })
  it('hides what is behind: the inside walls never show on an elevation', async () => {
    const { elevationDrawing } = await import('../drawing/views')
    const p = house('none')
    const s = elevationDrawing(p, 'down', { scale: 100, north: 0 })
    // every vertical wall line is at the ends of the house: nothing from the walls inside
    const xs = s.lines.filter((l) => l.layer === 'wall' && l.weight === 'medium' && Math.abs(l.a.x - l.b.x) < 1e-6).map((l) => l.a.x)
    const x0 = Math.min(...xs), x1 = Math.max(...xs)
    expect(xs.every((x) => Math.abs(x - x0) < 1e-6 || Math.abs(x - x1) < 1e-6)).toBe(true)
    // the windows of the south wall, both floors (one window detail is 4 frame + 4 glass + 3 sill lines at least)
    expect(s.lines.filter((l) => l.layer === 'window').length).toBeGreaterThan(40)
  })
  it('a hipped roof rises 25° from the eaves to the ridge', async () => {
    const { elevationDrawing, roofPlanDrawing } = await import('../drawing/views')
    const p = house('hip')
    const r = roofPlanDrawing(p, { scale: 100 })!
    expect(r.texts.filter((t) => t.text === '25°')).toHaveLength(4)
    const ridge = r.texts.find((t) => t.text.startsWith('RIDGE'))!
    // eaves at the wall plate (+5.750 + 0.03); half the eaves width (10.24 + 0.9, on a 10 cm grid) up at tan 25°
    const expected = 5.75 + 0.03 + ((10.24 + 0.9) / 2) * Math.tan((25 * Math.PI) / 180)
    expect(Math.abs(Number(ridge.text.split('+')[1]) - expected)).toBeLessThan(0.05)
    expect(r.texts.some((t) => t.text === '450')).toBe(true)
    // a steeper pitch, a higher ridge
    p.roof.pitch = 35
    const s = elevationDrawing(p, 'down', { scale: 100, north: 0 })
    const top = Math.max(...s.texts.filter((t) => /^\+\d/.test(t.text)).map((t) => Number(t.text)))
    expect(top).toBeGreaterThan(expected + 1)
  })
  it('sections cut through the walls, slabs and the stair', async () => {
    const { sectionCuts, sectionDrawing } = await import('../drawing/views')
    const p = house('gable')
    const cuts = sectionCuts(p)
    expect(cuts.map((c) => c.id)).toEqual(['A', 'B'])
    // A runs across the sheet, through the stair (which runs across too)
    expect(cuts[0].a.y).toBeCloseTo(cuts[0].b.y, 6)
    const a = sectionDrawing(p, cuts[0], { scale: 100 })
    expect(a.title).toBe('SECTION A–A')
    // cut solids: walls on both floors, two slabs, steps
    expect(a.walls.length).toBeGreaterThan(8)
    const tops = a.walls.map((poly) => -Math.min(...poly[0].map((q) => q.y)))
    expect(tops.some((h) => Math.abs(h - 2.95) < 0.01)).toBe(true) // the first floor's slab top
    expect(tops.some((h) => h > 0.1 && h < 2.9 && Math.abs(h - 2.95) > 0.05)).toBe(true) // a step
    expect(a.texts.some((t) => t.layer === 'room')).toBe(true)
    // the roof is cut too
    expect(a.lines.some((l) => l.weight === 'thick' && l.a.y < -5.7)).toBe(true)
  })
  it('the sheets: plans, roof plan, elevations two to a page, sections; the DXF has them too', async () => {
    const p = house('hip')
    const sheets = buildSheets(p, defaultSheetOptions(p))
    expect(sheets.map((s) => s.number)).toEqual(['A-101', 'A-102', 'A-103', 'A-201', 'A-202', 'A-301'])
    expect(sheets.map((s) => s.title)).toEqual(['GROUND FLOOR PLAN', 'FIRST FLOOR PLAN', 'ROOF PLAN', 'ELEVATIONS', 'ELEVATIONS', 'SECTIONS'])
    const dxf = planDxf(p, { scale: 100, levels: [], dims: true, rooms: true, areas: true, views: true })
    for (const l of ['A-ROOF-OTLN', 'A-ELEV-OTLN', 'A-SECT-MCUT', 'A-SECT-BYND', 'SOUTH ELEVATION', 'SECTION A–A', 'ROOF PLAN']) expect(dxf).toContain(l)
  })
})

