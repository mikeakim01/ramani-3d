import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ASSETS, MATERIALS, search } from '../env/catalog'
import { makeObject } from '../env/builders'
import { _setPart, splitFile } from '../env/files'

const racks = ASSETS.filter((a) => a.tab === 'storage')

describe('storage racks', () => {
  it('five racks, each a part of the racks model file, with finishes that exist', () => {
    expect(racks.map((a) => a.id).sort()).toEqual(['storage.backed', 'storage.gondola', 'storage.heavy', 'storage.rail', 'storage.slim'])
    for (const a of racks) {
      expect(splitFile(a.file!).file).toBe('storage-racks.glb')
      expect(a.category).toBe('furniture')
      expect(a.materials.length).toBeGreaterThan(1)
      for (const m of a.materials) expect(MATERIALS[m]).toBeDefined()
      expect(a.dims.every((d) => d > 0.3 && d < 2.5)).toBe(true)
    }
  })
  it('are found by search', () => {
    expect(search('shelf').some((a) => a.id === 'storage.heavy')).toBe(true)
    expect(search('duka').map((a) => a.id)).toContain('storage.gondola')
  })
  it('show an outline box of their size until the file loads, then the shared mesh in the chosen finish', () => {
    const before = makeObject('storage.heavy', null)
    const ph = before.children[0] as THREE.Mesh
    expect(ph.userData.placeholder).toBe(true)
    const size = new THREE.Box3().setFromObject(before).getSize(new THREE.Vector3())
    expect(size.x).toBeCloseTo(1.7, 2)
    expect(size.y).toBeCloseTo(1.8, 2)

    const g = new THREE.BoxGeometry(1.7, 1.8, 0.73)
    _setPart('storage-racks.glb#heavy', g)
    const a = makeObject('storage.heavy', 'metal.blue'), b = makeObject('storage.heavy', 'metal.blue')
    const ma = a.children[0] as THREE.Mesh, mb = b.children[0] as THREE.Mesh
    expect(ma.userData.placeholder).toBeUndefined()
    expect(ma.geometry).toBe(g)
    expect(mb.geometry).toBe(ma.geometry)
    expect(ma.userData.shared).toBe(true)
    expect((ma.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(MATERIALS['metal.blue'].colour.slice(1))
  })
})
