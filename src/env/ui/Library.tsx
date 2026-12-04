/** Left panel: the asset library — tabs, search, thumbnails, place by click or drag. */
import { useMemo, useState } from 'react'
import { ASSETS, GROUNDS, type LibraryTab, search } from '../catalog'
import { MAX_NEIGHBOURS, SLOTS, type Environment, type Slot } from '../model'
import { Thumb } from './common'
import type { LibSheet } from './Studio'

export const TABS: { id: LibraryTab; label: string }[] = [
  { id: 'people', label: 'People' },
  { id: 'trees', label: 'Trees' },
  { id: 'plants', label: 'Plants' },
  { id: 'grass', label: 'Grass' },
  { id: 'outdoor', label: 'Outdoor' },
  { id: 'interior', label: 'Interior' },
  { id: 'storage', label: 'Storage' },
  { id: 'houses', label: 'Houses' },
  { id: 'ground', label: 'Ground' },
]

export interface LibraryProps {
  /** phones: how far the library sheet is open */
  sheet: LibSheet
  onSheet: (s: LibSheet) => void
  env: Environment
  placing: string | null
  painting: string | null
  onPlace: (asset: string) => void
  onPaint: (ground: string) => void
  onBase: (ground: string) => void
  onAddNeighbour: (style: string, slot: Slot) => void
}

export function Library(p: LibraryProps) {
  const [tab, setTab] = useState<LibraryTab>('people')
  const [q, setQ] = useState('')
  const items = useMemo(() => (q.trim() ? search(q) : ASSETS.filter((a) => a.tab === tab)), [q, tab])
  const grounds = GROUNDS.filter((g) => (q.trim() ? `${g.name} ${g.tags.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()) : g.tab === tab))
  const groups = [...new Set(items.filter((a) => a.tab !== 'houses').map((a) => a.group))]
  const used = new Set(p.env.neighbours.map((n) => n.slot))
  const free = SLOTS.filter((s) => !used.has(s.id))

  // phones: swipe the handle up/down to resize the sheet, tap to step through the sizes
  const order: LibSheet[] = ['tucked', 'peek', 'open']
  const at = order.indexOf(p.sheet)
  let y0 = 0
  return (
    <aside className="es-left" aria-label="Asset library">
      <button type="button" className="es-grip" aria-label={p.sheet === 'open' ? 'Make the library smaller' : 'Show more of the library'} aria-expanded={p.sheet !== 'tucked'}
        onPointerDown={(e) => { y0 = e.clientY }}
        onPointerUp={(e) => {
          const dy = e.clientY - y0
          if (dy < -24) p.onSheet(order[Math.min(2, at + 1)])
          else if (dy > 24) p.onSheet(order[Math.max(0, at - 1)])
          else p.onSheet(p.sheet === 'open' ? 'tucked' : order[at + 1])
        }}><span /></button>
      <div className="es-search">
        <input type="search" placeholder="Search trees, people, pool…" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => { if (p.sheet !== 'open') p.onSheet('open') }} aria-label="Search the library" />
      </div>
      {!q.trim() && (
        <div className="es-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className={t.id === tab ? 'on' : ''} onClick={() => { setTab(t.id); if (p.sheet === 'tucked') p.onSheet('peek') }}>{t.label}</button>
          ))}
        </div>
      )}
      <div className="es-lib">
        {(tab === 'grass' || tab === 'ground' || q.trim()) && grounds.length > 0 && (
          <section>
            <h4>{tab === 'grass' && !q.trim() ? 'Grass — paint it on, or use it everywhere' : 'Ground — paint it on the plot'}</h4>
            <div className="es-grid">
              {grounds.map((g) => (
                <div key={g.id} className={`es-card ${p.painting === g.id ? 'on' : ''}`}>
                  <button type="button" className="es-card-main" onClick={() => p.onPaint(g.id)} title={`Paint ${g.name.toLowerCase()}`}>
                    <Thumb id={`ground:${g.id}`} alt="" />
                    <b>{g.name}</b>
                    <small>{p.env.terrain.base === g.id ? 'Base ground' : 'Paint brush'}</small>
                  </button>
                  {p.env.terrain.base !== g.id && <button type="button" className="es-card-alt" onClick={() => p.onBase(g.id)}>Use everywhere</button>}
                </div>
              ))}
            </div>
          </section>
        )}
        {tab === 'houses' && !q.trim() ? (
          <section>
            <h4>Neighbouring houses <span className="es-count">{p.env.neighbours.length} of {MAX_NEIGHBOURS}</span></h4>
            <p className="es-note">Up to three, beside or behind your plot. Your own building never counts toward the limit, and neighbours are never placed on it.</p>
            <div className="es-grid">
              {items.map((a) => {
                const style = a.id.slice(6)
                return (
                  <div key={a.id} className="es-card">
                    <div className="es-card-main static">
                      <Thumb id={a.id} alt="" />
                      <b>{a.name}</b>
                      <small>{a.dims[0]} × {a.dims[1]} m</small>
                    </div>
                    {free.length ? (
                      <select className="es-card-alt" aria-label={`Add ${a.name} as a neighbour`} value="" onChange={(e) => e.target.value && p.onAddNeighbour(style, e.target.value as Slot)}>
                        <option value="">Add to…</option>
                        {free.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    ) : <span className="es-card-alt muted">All 3 sides used</span>}
                  </div>
                )
              })}
            </div>
          </section>
        ) : (
          groups.map((g) => (
            <section key={g}>
              <h4>{g}</h4>
              <div className="es-grid">
                {items.filter((a) => a.group === g && a.tab !== 'houses').map((a) => (
                  <div key={a.id} className={`es-card ${p.placing === a.id ? 'on' : ''}`}>
                    <button
                      type="button" className="es-card-main" draggable
                      onDragStart={(e) => { e.dataTransfer.setData('text/x-ramani-asset', a.id); e.dataTransfer.effectAllowed = 'copy' }}
                      onClick={() => p.onPlace(a.id)}
                      title={`${a.name}: click, then click the ground — or drag it onto the model`}
                    >
                      <Thumb id={a.id} alt="" />
                      <b>{a.name}</b>
                      <small>{a.dims[0]} × {a.dims[1]} × {a.dims[2]} m</small>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
        {q.trim() && !items.length && !grounds.length && <p className="es-note">Nothing matches “{q}”.</p>}
      </div>
      <p className="es-licence">{tab === 'storage' && !q.trim()
        ? 'Storage racks come from your own model file (Storage_racks.fbx). Everything else is made by Ramani 3D in code (MIT).'
        : 'Library items are made by Ramani 3D in code (MIT), except the storage racks, from your own model file.'}</p>
    </aside>
  )
}
