/**
 * Time of day: sun direction and colour, sky, fog, ambient light and (at night) the lamps.
 * The sky is three.js' analytic Sky shader — no images to download.
 */
import * as THREE from 'three'
import { Sky } from 'three/examples/jsm/objects/Sky.js'
import type { Quality, TimeOfDay } from './model'

interface Look {
  /** sun elevation and azimuth, degrees (azimuth 0 = toward +Z / the street side) */
  el: number
  az: number
  sun: string
  sunI: number
  hemiSky: string
  hemiGround: string
  hemiI: number
  env: number
  turbidity: number
  rayleigh: number
  fog: string
  exposure: number
  lamps: number
}

export const TIME_LOOK: Record<TimeOfDay, Look> = {
  morning: { el: 16, az: 115, sun: '#ffd9b0', sunI: 2.2, hemiSky: '#cfe2ff', hemiGround: '#6b6250', hemiI: 0.75, env: 0.45, turbidity: 6, rayleigh: 2.2, fog: '#cfdbe6', exposure: 0.95, lamps: 0 },
  midday: { el: 68, az: 160, sun: '#fff8ec', sunI: 3.0, hemiSky: '#d8e8ff', hemiGround: '#7a6e58', hemiI: 0.9, env: 0.55, turbidity: 3, rayleigh: 1.2, fog: '#d7e4ef', exposure: 0.9, lamps: 0 },
  afternoon: { el: 38, az: 230, sun: '#ffeccf', sunI: 2.7, hemiSky: '#d2e3ff', hemiGround: '#776a52', hemiI: 0.85, env: 0.5, turbidity: 4, rayleigh: 1.6, fog: '#d4e0ea', exposure: 0.95, lamps: 0 },
  sunset: { el: 5, az: 255, sun: '#ff9a5a', sunI: 2.1, hemiSky: '#ffc9a0', hemiGround: '#4f3a35', hemiI: 0.55, env: 0.3, turbidity: 9, rayleigh: 3.2, fog: '#e7b48f', exposure: 1.0, lamps: 0.6 },
  night: { el: 28, az: 300, sun: '#9fb6ff', sunI: 0.22, hemiSky: '#22314f', hemiGround: '#0c0d12', hemiI: 0.28, env: 0.07, turbidity: 2, rayleigh: 0.3, fog: '#0d1220', exposure: 1.15, lamps: 1 },
}

/** the shadow map size per quality; low keeps shadows but cheaper */
export const SHADOW_SIZE: Record<Quality, number> = { low: 1024, medium: 2048, high: 4096 }
/** point lights allowed for lamps at night (the rest glow without lighting the ground) */
export const LAMP_LIGHTS: Record<Quality, number> = { low: 0, medium: 6, high: 14 }

export class Atmosphere {
  readonly sky = new Sky()
  private night: THREE.Mesh
  constructor() {
    this.sky.scale.setScalar(1800)
    this.sky.name = 'sky'
    // the analytic sky is tuned for exposure ~0.5; scale it so it suits the building's exposure
    const sm = this.sky.material as THREE.ShaderMaterial
    sm.fragmentShader = sm.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * 0.52, 1.0 );')
    // a dark dome with a few stars for night (the Sky shader is daylight only)
    const g = new THREE.SphereGeometry(1700, 32, 16)
    const c = document.createElement('canvas')
    c.width = 1024; c.height = 512
    const x = c.getContext('2d')!
    const grad = x.createLinearGradient(0, 0, 0, 512)
    grad.addColorStop(0, '#04060d'); grad.addColorStop(0.45, '#0b1326'); grad.addColorStop(0.5, '#1b2640'); grad.addColorStop(1, '#05070c')
    x.fillStyle = grad; x.fillRect(0, 0, 1024, 512)
    let s = 7
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    for (let i = 0; i < 900; i++) { const a = r(); x.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; x.fillRect(r() * 1024, r() * 240, a < 0.9 ? 1 : 2, a < 0.9 ? 1 : 2) }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    this.night = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, depthWrite: false, fog: false }))
    this.night.name = 'night-sky'
  }

  /** the sun's direction (scene space, unit) for a time; `front` is the street direction in scene space */
  sunDir(time: TimeOfDay, front: THREE.Vector3) {
    const L = TIME_LOOK[time]
    const base = Math.atan2(front.x, front.z)
    const az = base + (L.az * Math.PI) / 180, el = (L.el * Math.PI) / 180
    return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
  }

  /** apply to the scene and lights; returns the lamp level (0 = off, 1 = full) */
  apply(o: {
    scene: THREE.Scene; renderer: THREE.WebGLRenderer; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight
    time: TimeOfDay; front: THREE.Vector3; skyOn: boolean; span: number; quality: Quality
  }): number {
    const L = TIME_LOOK[o.time]
    const dir = this.sunDir(o.time, o.front)
    const u = this.sky.material.uniforms
    u.turbidity.value = L.turbidity
    u.rayleigh.value = L.rayleigh
    u.mieCoefficient.value = 0.005
    u.mieDirectionalG.value = 0.8
    u.sunPosition.value.copy(dir)
    const night = o.time === 'night'
    this.sky.visible = o.skyOn && !night
    this.night.visible = o.skyOn && night
    if (!this.sky.parent) o.scene.add(this.sky)
    if (!this.night.parent) o.scene.add(this.night)
    o.scene.background = o.skyOn ? null : new THREE.Color(L.fog)
    o.scene.fog = new THREE.Fog(L.fog, o.span * 2.2 + 60, o.span * 6 + 400)
    o.sun.color.set(L.sun)
    o.sun.intensity = L.sunI
    const R = o.span
    o.sun.position.copy(dir).multiplyScalar(R * 1.6)
    o.sun.target.position.set(0, 0, 0)
    const sz = SHADOW_SIZE[o.quality]
    if (o.sun.shadow.mapSize.x !== sz) {
      o.sun.shadow.mapSize.set(sz, sz)
      o.sun.shadow.map?.dispose()
      o.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget
    }
    const sc = o.sun.shadow.camera
    sc.left = sc.bottom = -R
    sc.right = sc.top = R
    sc.near = 0.5
    sc.far = R * 4
    sc.updateProjectionMatrix()
    o.hemi.color.set(L.hemiSky)
    o.hemi.groundColor.set(L.hemiGround)
    o.hemi.intensity = L.hemiI
    o.scene.environmentIntensity = L.env
    o.renderer.toneMappingExposure = L.exposure
    return L.lamps
  }

  /** back to the plain studio look (environment hidden) */
  clear(scene: THREE.Scene) {
    this.sky.visible = false
    this.night.visible = false
    scene.fog = null
    scene.background = null
  }

  dispose() {
    this.sky.geometry.dispose(); (this.sky.material as THREE.Material).dispose()
    this.night.geometry.dispose()
    const m = this.night.material as THREE.MeshBasicMaterial
    m.map?.dispose(); m.dispose()
  }
}
