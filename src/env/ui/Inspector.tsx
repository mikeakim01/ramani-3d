/** Right panel: properties of the selection, or the surroundings' settings when nothing is selected. */
import { assetById, CLIP_LABEL, GROUNDS, LINE_TYPES, MATERIALS, NEIGHBOUR_DEFAULTS, PERSON_CLIPS, ASSETS, type PersonClip } from '../catalog'
import { BUILDS, OUTFITS, SKIN_TONES, defaultLook, type Look } from '../people'
import { SLOTS, collisions, shapeTerrain, type EnvLine, type EnvObject, type Environment, type Neighbour, type PlantingZone } from '../model'
import { ROOF_STYLES, type RoofStyle } from '../../roof'
import type { EnvPick } from '../../viewer'

const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
import { ColorInput, Field, NameInput, Num, Range, Seg, Toggle, deg, rad, type StudioApi } from './common'

interface Props {
  api: StudioApi
  env: Environment
  sel: EnvPick | null
  onSelect: (p: EnvPick | null) => void
  onDuplicate: () => void
  onDelete: () => void
}

const hashSeed = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)

export function Inspector({ api, env, sel, onSelect, onDuplicate, onDelete }: Props) {
  const warn = collisions(env, api.building())
  const obj = sel?.kind === 'object' ? env.objects.find((o) => o.id === sel.id) : undefined
  const line = sel?.kind === 'line' ? env.lines.find((o) => o.id === sel.id) : undefined
  const zone = sel?.kind === 'zone' ? env.zones.find((o) => o.id === sel.id) : undefined
  const nb = sel?.kind === 'neighbour' ? env.neighbours.find((o) => o.id === sel.id) : undefined
  const edit = (label: string, f: () => void) => { f(); api.commit(label) }

  return (
    <aside className="es-right" aria-label="Properties">
      {obj ? <ObjectPanel o={obj} edit={edit} /> : line ? <LinePanel l={line} edit={edit} /> : zone ? <ZonePanel z={zone} edit={edit} /> : nb ? <NeighbourPanel n={nb} edit={edit} /> : <Settings api={api} env={env} edit={edit} />}
      {(obj || line || zone || nb) && (
        <div className="es-actions">
          {(obj || zone) && <button type="button" onClick={onDuplicate} title="Ctrl+D">Duplicate</button>}
          <button type="button" className="danger" onClick={onDelete} title="Delete">{nb ? 'Remove house' : 'Delete'}</button>
          <button type="button" onClick={() => onSelect(null)} title="Esc">Done</button>
        </div>
      )}
      {warn.length > 0 && (
        <div className="es-warn" role="alert">
          <b>Check placement</b>
          <ul>{warn.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
    </aside>
  )
}

// ------------------------------------------------------------------ objects and people

function ObjectPanel({ o, edit }: { o: EnvObject; edit: (l: string, f: () => void) => void }) {
  const a = assetById(o.asset)
  const person = o.category === 'person'
  const look = { ...defaultLook(o.asset, hashSeed(o.id)), ...(o.look ?? {}) } as Look
  const setLook = (k: keyof Look, v: string) => edit('Change outfit', () => { o.look = { ...(o.look ?? {}), [k]: v } })
  return (
    <>
      <header className="es-head">
        <small>{person ? 'Person' : a?.group ?? o.category}</small>
        <NameInput value={o.name} onChange={(t) => edit('Rename', () => { o.name = t })} />
      </header>
      <div className="es-row2">
        <Field label="X"><Num value={o.x} suffix="m" onChange={(v) => edit(`Move ${o.name}`, () => { o.x = v })} /></Field>
        <Field label="Y"><Num value={o.y} suffix="m" onChange={(v) => edit(`Move ${o.name}`, () => { o.y = v })} /></Field>
      </div>
      <div className="es-row2">
        <Field label="Rotation">
          <span className="es-turn">
            <Num value={deg(o.rot)} digits={0} step={5} suffix="°" onChange={(v) => edit(`Rotate ${o.name}`, () => { o.rot = rad(v) })} />
            <button type="button" title="Turn 90° left" aria-label="Turn 90 degrees left" onClick={() => edit(`Rotate ${o.name}`, () => { o.rot += Math.PI / 2 })}>↺</button>
            <button type="button" title="Turn 90° right" aria-label="Turn 90 degrees right" onClick={() => edit(`Rotate ${o.name}`, () => { o.rot -= Math.PI / 2 })}>↻</button>
          </span>
        </Field>
        <Field label="Above ground" hint={person ? 'Stand on a terrace or step' : undefined}><Num value={o.lift} min={0} max={20} suffix="m" onChange={(v) => edit(`Raise ${o.name}`, () => { o.lift = v })} /></Field>
      </div>
      {person ? (
        <Field label="Size" hint="People stay 85–115 % of the character's height">
          <Num value={o.scale[1] * 100} digits={0} step={5} min={85} max={115} suffix="%" onChange={(v) => edit(`Resize ${o.name}`, () => { const k = v / 100; o.scale = [k, k, k] })} />
        </Field>
      ) : (
        <div className="es-row3">
          {(['Width', 'Height', 'Depth'] as const).map((lab, i) => (
            <Field key={lab} label={lab}><Num value={o.scale[i] * 100} digits={0} step={10} min={20} max={600} suffix="%" onChange={(v) => edit(`Resize ${o.name}`, () => { const s = [...o.scale] as [number, number, number]; s[i] = v / 100; o.scale = s })} /></Field>
          ))}
        </div>
      )}
      {!person && a && a.materials.length > 0 && (
        <Field label="Material">
          <div className="es-swatches">
            {a.materials.map((m) => (
              <button key={m} type="button" title={MATERIALS[m]?.name ?? m} aria-label={MATERIALS[m]?.name ?? m} className={(o.material ?? a.materials[0]) === m ? 'on' : ''} style={{ background: MATERIALS[m]?.colour }} onClick={() => edit(`Change material`, () => { o.material = m })} />
            ))}
          </div>
        </Field>
      )}
      {person && (
        <>
          <Field label="Animation">
            <select value={o.anim?.clip ?? 'idle'} onChange={(e) => edit('Change animation', () => { o.anim = { clip: e.target.value, speed: o.anim?.speed ?? 1 } })}>
              {(a?.clips ?? PERSON_CLIPS).map((c) => <option key={c} value={c}>{CLIP_LABEL[c as PersonClip]}</option>)}
            </select>
          </Field>
          {(o.anim?.clip === 'sit' || o.anim?.clip === 'relax') && <p className="es-note">Seated people need something to sit on: a bench, chair or lounger at about 45 cm.</p>}
          {o.anim?.clip === 'walk' && <p className="es-note">Walkers pace 6 m back and forth along the way they face.</p>}
          <Range label="Animation speed" value={o.anim?.speed ?? 1} min={0.25} max={2} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => edit('Change animation speed', () => { o.anim = { clip: o.anim?.clip ?? 'idle', speed: v } })} />
          <Field label="Build"><Seg label="Build" value={look.build} options={BUILDS} onChange={(v) => setLook('build', v)} /></Field>
          <Field label="Clothing">
            <select value={look.outfit} onChange={(e) => setLook('outfit', e.target.value)}>
              {OUTFITS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </Field>
          <Field label="Skin">
            <div className="es-swatches">{SKIN_TONES.map((c) => <button key={c} type="button" aria-label={`Skin tone ${c}`} className={look.skin === c ? 'on' : ''} style={{ background: c }} onClick={() => setLook('skin', c)} />)}</div>
          </Field>
          <div className="es-row3">
            <Field label="Top"><ColorInput label="Top colour" value={look.top} onChange={(c) => setLook('top', c)} /></Field>
            <Field label="Bottom"><ColorInput label="Bottom colour" value={look.bottom} onChange={(c) => setLook('bottom', c)} /></Field>
            <Field label="Hair"><ColorInput label="Hair colour" value={look.hair} onChange={(c) => setLook('hair', c)} /></Field>
          </div>
        </>
      )}
      <div className="es-row2">
        <Toggle on={o.visible} onChange={(v) => edit(v ? 'Show' : 'Hide', () => { o.visible = v })}>Visible</Toggle>
        <Toggle on={!!o.locked} onChange={(v) => edit(v ? 'Lock' : 'Unlock', () => { o.locked = v })}>Locked</Toggle>
      </div>
      {a && <p className="es-meta">{a.name} · {a.source} · {a.licence}</p>}
    </>
  )
}

// ------------------------------------------------------------------ lines, zones, neighbours

function LinePanel({ l, edit }: { l: EnvLine; edit: (l: string, f: () => void) => void }) {
  const t = LINE_TYPES.find((x) => x.kind === l.kind)!
  const length = l.points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - l.points[i].x, p.y - l.points[i].y), 0)
  const standing = l.kind === 'wall' || l.kind === 'fence' || l.kind === 'hedge'
  return (
    <>
      <header className="es-head">
        <small>{t.name}</small>
        <NameInput value={l.name} onChange={(t) => edit('Rename', () => { l.name = t })} />
      </header>
      <p className="es-meta">{l.points.length} points · {length.toFixed(1)} m long</p>
      <div className="es-row2">
        <Field label={standing ? 'Thickness' : 'Width'}><Num value={l.width} min={0.04} max={20} suffix="m" onChange={(v) => edit(`Resize ${l.name}`, () => { l.width = v })} /></Field>
        {standing && <Field label="Height"><Num value={l.height} min={0.3} max={6} suffix="m" onChange={(v) => edit(`Resize ${l.name}`, () => { l.height = v })} /></Field>}
      </div>
      <Field label="Material">
        <div className="es-swatches">
          {t.materials.map((m) => <button key={m} type="button" title={MATERIALS[m]?.name ?? m} aria-label={MATERIALS[m]?.name ?? m} className={l.material === m ? 'on' : ''} style={{ background: MATERIALS[m]?.colour }} onClick={() => edit('Change material', () => { l.material = m })} />)}
        </div>
      </Field>
      {!l.locked && <p className="es-hint">Drag the white points to reshape it. The yellow dots between them add a point; {touch ? 'double-tap' : 'click'} a white point{touch ? '' : ' and press Delete'} to remove it. The red square moves the whole {t.name.toLowerCase()}.</p>}
      <button type="button" className="es-link" onClick={() => edit(`Turn ${l.name}`, () => {
        // a quarter turn about its middle
        const cx = l.points.reduce((a, q) => a + q.x, 0) / l.points.length, cy = l.points.reduce((a, q) => a + q.y, 0) / l.points.length
        l.points = l.points.map((q) => ({ x: cx - (q.y - cy), y: cy + (q.x - cx) }))
      })}>Turn it 90°</button>
      {l.points.length > 2 && <button type="button" className="es-link" onClick={() => edit('Remove last point', () => { l.points = l.points.slice(0, -1) })}>Remove the last point</button>}
      <Toggle on={l.visible} onChange={(v) => edit(v ? 'Show' : 'Hide', () => { l.visible = v })}>Visible</Toggle>
    </>
  )
}

function ZonePanel({ z, edit }: { z: PlantingZone; edit: (l: string, f: () => void) => void }) {
  const plants = ASSETS.filter((a) => a.tab === 'plants' || a.id === 'tree.citrus' || a.id === 'tree.banana')
  const n = Math.floor(z.w / Math.max(0.3, z.spacing) + 0.5) * Math.floor(z.h / Math.max(0.3, z.spacing) + 0.5)
  return (
    <>
      <header className="es-head">
        <small>Planting zone</small>
        <NameInput value={z.name} onChange={(t) => edit('Rename', () => { z.name = t })} />
      </header>
      <Field label="Plant">
        <select value={z.asset} onChange={(e) => edit('Change plant', () => { z.asset = e.target.value })}>
          {plants.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Field>
      <Field label="Spacing" hint={`About ${n} plants, drawn as instances`}><Num value={z.spacing} min={0.3} max={8} suffix="m" onChange={(v) => edit('Change spacing', () => { z.spacing = v })} /></Field>
      <div className="es-row2">
        <Field label="Width"><Num value={z.w} min={0.5} max={80} suffix="m" onChange={(v) => edit('Resize zone', () => { z.w = v })} /></Field>
        <Field label="Depth"><Num value={z.h} min={0.5} max={80} suffix="m" onChange={(v) => edit('Resize zone', () => { z.h = v })} /></Field>
      </div>
      <div className="es-row3">
        <Field label="X"><Num value={z.x} suffix="m" onChange={(v) => edit('Move zone', () => { z.x = v })} /></Field>
        <Field label="Y"><Num value={z.y} suffix="m" onChange={(v) => edit('Move zone', () => { z.y = v })} /></Field>
        <Field label="Turn"><Num value={deg(z.rot)} digits={0} step={15} suffix="°" onChange={(v) => edit('Rotate zone', () => { z.rot = rad(v) })} /></Field>
      </div>
      {!z.locked && <p className="es-hint">Drag the red square to move the zone and the blue diamond to resize it.</p>}
      <Toggle on={z.visible} onChange={(v) => edit(v ? 'Show' : 'Hide', () => { z.visible = v })}>Visible</Toggle>
    </>
  )
}

function NeighbourPanel({ n, edit }: { n: Neighbour; edit: (l: string, f: () => void) => void }) {
  const styles = Object.keys(NEIGHBOUR_DEFAULTS)
  return (
    <>
      <header className="es-head">
        <small>Neighbouring house</small>
        <b className="es-name">{SLOTS.find((s) => s.id === n.slot)!.label}</b>
      </header>
      <Field label="Style">
        <select value={n.style} onChange={(e) => edit('Change house style', () => { n.style = e.target.value; const d = NEIGHBOUR_DEFAULTS[n.style]; n.roof = d.roof })}>
          {styles.map((s) => <option key={s} value={s}>{assetById(`house.${s}`)?.name ?? s}</option>)}
        </select>
      </Field>
      <Field label="Roof">
        <select value={n.roof} onChange={(e) => edit('Change roof', () => { n.roof = e.target.value as RoofStyle })}>
          {ROOF_STYLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      </Field>
      <div className="es-row2">
        <Field label="Walls"><ColorInput label="Wall colour" value={n.colour} onChange={(c) => edit('Change colour', () => { n.colour = c })} /></Field>
        <Field label="Roof colour"><ColorInput label="Roof colour" value={n.roofColour} onChange={(c) => edit('Change colour', () => { n.roofColour = c })} /></Field>
      </div>
      <div className="es-row2">
        <Field label="Gap from your plot" hint="Negative pulls it in: you'll be warned of overlaps"><Num value={n.distance} min={-30} max={60} suffix="m" onChange={(v) => edit('Move neighbour', () => { n.distance = v })} /></Field>
        <Field label={n.slot === 'behind' ? 'Slide sideways' : 'Slide back/forward'}><Num value={n.shift} min={-40} max={40} suffix="m" onChange={(v) => edit('Move neighbour', () => { n.shift = v })} /></Field>
      </div>
      <div className="es-row2">
        <Field label="Rotation"><Num value={deg(n.rot)} digits={0} step={15} suffix="°" onChange={(v) => edit('Rotate neighbour', () => { n.rot = rad(v) })} /></Field>
        <Field label="Size"><Num value={n.scale * 100} digits={0} step={5} min={60} max={150} suffix="%" onChange={(v) => edit('Resize neighbour', () => { n.scale = v / 100 })} /></Field>
      </div>
      <Toggle on={n.visible} onChange={(v) => edit(v ? 'Show neighbour' : 'Hide neighbour', () => { n.visible = v })}>Visible</Toggle>
    </>
  )
}

// ------------------------------------------------------------------ nothing selected: surroundings settings

function Settings({ api, env, edit }: { api: StudioApi; env: Environment; edit: (l: string, f: () => void) => void }) {
  const t = env.terrain
  const reshape = (label: string, f: () => void) => edit(label, () => { f(); env.terrain = shapeTerrain(env.terrain, api.keep()) })
  const st = api.viewer()?.envStats()
  return (
    <>
      <header className="es-head">
        <small>Surroundings</small>
        <b className="es-name">Terrain and plot</b>
      </header>
      <p className="es-note">Click anything in the view to edit it. Your building is never moved: the ground under it stays level with its floor.</p>
      <Field label="Terrain">
        <Seg label="Terrain shape" value={t.shape === 'custom' ? 'flat' : t.shape} options={[{ id: 'flat', label: 'Flat' }, { id: 'slope', label: 'Slope' }, { id: 'raised', label: 'Raised plot' }]}
          onChange={(v) => reshape(`Terrain: ${v}`, () => { t.shape = v })} />
      </Field>
      {t.shape === 'custom' && <p className="es-note">Sculpted by hand. Choosing a shape replaces the sculpting.</p>}
      {t.shape === 'slope' && (
        <div className="es-row2">
          <Field label="Fall"><Num value={t.slopePct} min={0} max={30} step={1} digits={0} suffix="%" onChange={(v) => reshape('Change slope', () => { t.slopePct = v })} /></Field>
          <Field label="Downhill toward">
            <select value={String(Math.round(deg(t.slopeDir - Math.atan2(env.settings.front.y, env.settings.front.x))) % 360)}
              onChange={(e) => reshape('Change slope', () => { t.slopeDir = Math.atan2(env.settings.front.y, env.settings.front.x) + rad(Number(e.target.value)) })}>
              <option value="0">The street</option><option value="90">The right</option><option value="180">The back</option><option value="270">The left</option>
            </select>
          </Field>
        </div>
      )}
      {t.shape === 'raised' && <Field label="House platform above the surroundings"><Num value={t.raise} min={0.1} max={5} suffix="m" onChange={(v) => reshape('Change platform height', () => { t.raise = v })} /></Field>}
      <Field label="Base ground">
        <select value={t.base} onChange={(e) => edit('Change ground', () => { t.base = e.target.value })}>
          {GROUNDS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </Field>
      <div className="es-row2">
        <Toggle on={t.grid} onChange={(v) => edit(v ? 'Show ground grid' : 'Hide ground grid', () => { t.grid = v })}>1 m grid</Toggle>
        <Toggle on={t.visible} onChange={(v) => edit(v ? 'Show terrain' : 'Hide terrain', () => { t.visible = v })}>Terrain</Toggle>
      </div>
      <h5>Main plot</h5>
      <div className="es-row2">
        <Field label="Width"><Num value={env.settings.plot.x1 - env.settings.plot.x0} min={5} max={200} suffix="m" onChange={(v) => edit('Resize plot', () => { const P = env.settings.plot, c = (P.x0 + P.x1) / 2; env.settings.plot = { ...P, x0: c - v / 2, x1: c + v / 2 } })} /></Field>
        <Field label="Depth"><Num value={env.settings.plot.y1 - env.settings.plot.y0} min={5} max={200} suffix="m" onChange={(v) => edit('Resize plot', () => { const P = env.settings.plot, c = (P.y0 + P.y1) / 2; env.settings.plot = { ...P, y0: c - v / 2, y1: c + v / 2 } })} /></Field>
      </div>
      <p className="es-note">Neighbours stand outside this plot (shown in red when guides are on).</p>
      {st && (
        <dl className="es-stats">
          <dt>Objects</dt><dd>{st.objects}</dd>
          <dt>People (animating)</dt><dd>{st.people} ({st.animated})</dd>
          <dt>Grass tufts</dt><dd>{st.grass.toLocaleString()}</dd>
          <dt>Draw calls</dt><dd>{st.calls}</dd>
        </dl>
      )}
    </>
  )
}
