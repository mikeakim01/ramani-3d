import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ASSETS, MATERIALS } from '../env/catalog'
import { partsOf } from '../env/builders'
import { interiorIds } from '../env/interior'

const items = ASSETS.filter((a) => a.tab === 'interior')

const box = (id: string, m: string | null = null) => {
  const b = new THREE.Box3()
  for (const p of partsOf(id, m)) { p.geo.computeBoundingBox(); b.union(p.geo.boundingBox!) }
  return b
}

describe('interior furniture', () => {
  it('every catalogue piece has a builder, and every builder a catalogue entry', () => {
    expect(items.length).toBeGreaterThanOrEqual(35)
    expect(items.map((a) => a.id).sort()).toEqual(interiorIds().sort())
  })
  it('finishes exist and each piece builds in each of them', () => {
    for (const a of items) {
      for (const m of a.materials) expect(MATERIALS[m], `${a.id} ${m}`).toBeDefined()
      for (const m of a.materials.length ? a.materials : [null]) expect(partsOf(a.id, m).length, `${a.id} ${m}`).toBeGreaterThan(0)
    }
  })
  it('is built to its listed size, centred, standing on the floor', () => {
    const off: string[] = []
    for (const a of items) {
      const b = box(a.id), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3())
      const [w, d, h] = a.dims
      const bad = Math.abs(s.x - w) > 0.06 || Math.abs(s.z - d) > 0.06 || Math.abs(b.max.y - h) > 0.06 || b.min.y < -0.005 || Math.abs(c.x) > 0.06 || Math.abs(c.z) > 0.15
      if (bad) off.push(`${a.id}: built ${s.x.toFixed(2)} × ${s.z.toFixed(2)} × ${b.max.y.toFixed(2)} (min y ${b.min.y.toFixed(3)}, centre ${c.x.toFixed(2)}, ${c.z.toFixed(2)}), listed ${w} × ${d} × ${h}`)
    }
    expect(off).toEqual([])
  })
  it('is cheap to draw: a handful of merged parts each', () => {
    for (const a of items) expect(partsOf(a.id).length, a.id).toBeLessThanOrEqual(12)
  })
})
