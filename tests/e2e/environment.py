"""
Environment Studio end-to-end checks (the brief's testing list), run against the production
build served locally with the site's real security headers:

    npm run build && npx vite preview --port 4173 &
    python tests/e2e/environment.py
"""
import io, json, os, sys, time, zipfile
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FIX = os.path.join(ROOT, 'tests', 'fixtures')
cfg = json.load(open(os.path.join(ROOT, 'vercel.json')))
HDRS = {h['key']: h['value'] for h in cfg['headers'][0]['headers'] if h['key'] != 'Strict-Transport-Security'}
HDRS['Content-Security-Policy'] = HDRS['Content-Security-Policy'].replace('; upgrade-insecure-requests', '')

results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail else ''), flush=True)

# plan point → screen point, and helpers on the live app
JS = '''
window.__t = {
  get e() { return window.ramani.project.environment },
  get v() { return window.ramani.viewer },
  screen(x, y) {
    const v = window.ramani.viewer, o = v.origin
    const p = { x: x + o.x, y: v.env.groundAt(x, y) + o.y, z: y + o.z }
    const w = new (v.camera.position.constructor)(p.x, p.y, p.z).project(v.camera)
    const r = v.renderer.domElement.getBoundingClientRect()
    return [r.left + (w.x + 1) / 2 * r.width, r.top + (1 - w.y) / 2 * r.height]
  },
  levels() { return JSON.stringify(window.ramani.project.levels) },
  modelBox() { const v = window.ramani.viewer; const b = new (v.model.position.constructor)(); return JSON.stringify(v.model.children.map(c => c.geometry ? c.geometry.attributes.position.count : 0)) },
  objectAt(id) { return window.ramani.viewer.env.objectOf('object', id) },
}
'''

def new_page(browser, **opts):
    ctx = browser.new_context(accept_downloads=True, viewport={'width': 1440, 'height': 900}, **opts)
    def route(r):
        if '/api/health' in r.request.url:
            return r.fulfill(json={'ok': True, 'ai': False})
        resp = r.fetch()
        r.fulfill(response=resp, headers={**resp.headers, **HDRS})
    ctx.route(BASE + '**', route)
    ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'fonts' not in m.text and 'ERR_FAILED' not in m.text else None)
    pg.goto(BASE); pg.wait_for_timeout(800)
    return ctx, pg, errs

def ev(pg, expr, arg=None):
    pg.evaluate(JS)
    return pg.evaluate(expr, arg) if arg is not None else pg.evaluate(expr)

def click_plan(pg, x, y):
    sx, sy = ev(pg, '([x, y]) => __t.screen(x, y)', [x, y])
    pg.mouse.click(sx, sy)
    pg.wait_for_timeout(350)

def num_field(pg, label, value):
    """type into a numeric field in the properties panel, by its label"""
    f = pg.locator('.es-right .es-field', has=pg.locator(f'span:text-is("{label}")')).locator('input').first
    f.fill(str(value)); f.press('Enter'); pg.wait_for_timeout(400)

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx, pg, errs = new_page(browser)
    pg.set_input_files('#openJson', os.path.join(FIX, 'demo-project-v2.ramani.json')); pg.wait_for_timeout(900)
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1500)
    levels0 = ev(pg, '__t.levels()')
    model0 = ev(pg, '__t.modelBox()')

    # ---------------- open the studio: the default neighbourhood appears
    pg.click('#envBtn'); pg.wait_for_selector('.es-left', timeout=30000); pg.wait_for_timeout(2500)
    st = ev(pg, '__t.v.envStats()')
    check('Studio opens with a default neighbourhood', st['objects'] > 10 and st['neighbours'] == 3 and st['people'] >= 3, json.dumps(st))
    check('Library has thumbnails (real 3D renders)', pg.locator('.es-card-main img').count() >= 3)

    # ---------------- people: add, ground placement, animation, move, rotate
    n0 = ev(pg, '__t.e.objects.length')
    pg.click('.es-card-main[title^="Woman"]'); pg.wait_for_timeout(200)
    click_plan(pg, ev(pg, '__t.e.settings.plot.x0') + 3, ev(pg, '__t.e.settings.plot.y1') - 3)
    added = ev(pg, '__t.e.objects[__t.e.objects.length - 1]')
    check('People: add a person by clicking the ground', ev(pg, '__t.e.objects.length') == n0 + 1 and added['category'] == 'person', added['name'])
    pid = added['id']
    gy = ev(pg, '(id) => { const o = __t.e.objects.find(o => o.id === id); return [__t.objectAt(id).position.y, __t.v.env.groundAt(o.x, o.y)] }', pid)
    check('People: stands on the ground (no floating or sinking)', abs(gy[0] - gy[1]) < 0.005, f'feet {gy[0]:.3f} m, ground {gy[1]:.3f} m')
    pose = '(id) => { const s = []; __t.objectAt(id).traverse(b => { if (b.isBone) s.push(...b.quaternion.toArray().map(v => v.toFixed(4))) }); return s.join(",") }'
    q0 = ev(pg, pose, pid)
    pg.wait_for_timeout(1200)
    q1 = ev(pg, pose, pid)
    check('People: animation plays (bones move over time)', q0 != q1)
    num_field(pg, 'X', round(added['x'] + 2, 2))
    check('People: move with the X field', abs(ev(pg, '(id) => __t.e.objects.find(o => o.id === id).x', pid) - (added['x'] + 2)) < 0.01)
    num_field(pg, 'Rotation', 90)
    rot = ev(pg, '(id) => [__t.e.objects.find(o => o.id === id).rot, __t.objectAt(id).rotation.y]', pid)
    check('People: rotate with the Rotation field', abs(rot[0] - 1.5708) < 0.01 and abs(rot[1] - rot[0]) < 0.001, f'{rot[0]:.3f} rad')
    pg.select_option('.es-right select >> nth=0', 'walk'); pg.wait_for_timeout(1000)
    w = ev(pg, '(id) => [__t.e.objects.find(o => o.id === id).anim.clip, __t.objectAt(id).position.x]', pid)
    pg.wait_for_timeout(800)
    w2 = ev(pg, '(id) => __t.objectAt(id).position.x', pid)
    check('People: switch to walking (moves along its path)', w[0] == 'walk' and abs(w2 - w[1]) > 0.05, f'{w[1]:.2f} → {w2:.2f}')
    # the gizmo reports a finished drag through onEnvMove (dragging its handles headlessly is unreliable)
    ev(pg, '(id) => { const o = __t.objectAt(id); __t.v.onEnvMove({ kind: "object", id }, { x: o.position.x + 1, y: o.position.z, lift: 0, rot: 0.3, scale: [1, 1, 1] }) }', pid)
    moved = ev(pg, '(id) => __t.e.objects.find(o => o.id === id).rot', pid)
    check('People: a gizmo move updates the person', abs(moved - 0.3) < 0.001)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(500)
    check('Undo: Ctrl+Z puts the move back', abs(ev(pg, '(id) => __t.e.objects.find(o => o.id === id).rot', pid) - 1.5708) < 0.01)
    pg.keyboard.press('Control+d'); pg.wait_for_timeout(500)
    check('People: duplicate (Ctrl+D)', ev(pg, '__t.e.objects.length') == n0 + 2)
    pg.keyboard.press('Delete'); pg.wait_for_timeout(500)
    check('People: delete', ev(pg, '__t.e.objects.length') == n0 + 1)

    # ---------------- trees by drag and drop
    pg.click('.es-tabs button:text-is("Trees")'); pg.wait_for_timeout(300)
    tx, ty = ev(pg, '__t.screen(__t.e.settings.plot.x1 - 3, __t.e.settings.plot.y1 - 6)')
    pg.locator('.es-card-main[title^="Acacia"]').drag_to(pg.locator('#model canvas'), target_position={'x': tx - pg.locator('#model canvas').bounding_box()['x'], 'y': ty - pg.locator('#model canvas').bounding_box()['y']})
    pg.wait_for_timeout(800)
    check('Trees: drag from the library onto the ground', ev(pg, '__t.e.objects.some(o => o.asset === "tree.acacia")'))
    tid = ev(pg, '__t.e.objects.find(o => o.asset === "tree.acacia").id')
    pg.locator('.es-right .es-field', has=pg.locator('span:text-is("Height")')).locator('input').fill('150'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    check('Trees: resize', abs(ev(pg, '(id) => __t.objectAt(id).scale.y', tid) - 1.5) < 0.001)

    # ---------------- grass: paint a patch, grass grows there
    pg.keyboard.press('Escape'); pg.click('.es-tabs button:text-is("Grass")'); pg.wait_for_timeout(300)
    pg.click('.es-card-main[title="Paint dry grass"]'); pg.wait_for_timeout(300)
    g0 = ev(pg, '__t.e.terrain.paint')
    cx, cy = ev(pg, '[__t.e.settings.plot.x0 + 4, __t.e.settings.plot.y0 + 4]')
    a = ev(pg, '([x, y]) => __t.screen(x, y)', [cx, cy]); b = ev(pg, '([x, y]) => __t.screen(x, y)', [cx + 4, cy + 2])
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=8); pg.mouse.up(); pg.wait_for_timeout(1200)
    check('Grass: paint dry grass onto the plot', ev(pg, '__t.e.terrain.paint') != g0 and ev(pg, '__t.v.envStats().grass') > 1000)
    pg.keyboard.press('Escape')

    # ---------------- gardens: a planting zone
    z0 = ev(pg, '__t.e.zones.length')
    pg.click('.es-tools button:text-is("Planting zone")'); pg.wait_for_timeout(200)
    zx, zy = ev(pg, '[__t.e.settings.plot.x1 - 8, __t.e.settings.plot.y0 + 3]')
    click_plan(pg, zx, zy); click_plan(pg, zx + 4, zy + 2.5)
    check('Gardens: create a planting zone (instanced plants)', ev(pg, '__t.e.zones.length') == z0 + 1 and ev(pg, '__t.v.envStats().instances') > 100)

    # ---------------- handles: move a zone, reshape a path; snapping
    zid = ev(pg, '__t.e.zones[__t.e.zones.length - 1].id')
    check('Handles: a selected planting zone shows a move and a size handle', ev(pg, '__t.v.handles ? __t.v.handles.children.length : 0') == 2)
    z = ev(pg, '(id) => __t.e.zones.find(z => z.id === id)', zid)
    a = ev(pg, '([x, y]) => __t.screen(x, y)', [z['x'], z['y']]); b = ev(pg, '([x, y]) => __t.screen(x, y)', [z['x'] + 2, z['y']])
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=8); pg.mouse.up(); pg.wait_for_timeout(500)
    z2 = ev(pg, '(id) => __t.e.zones.find(z => z.id === id)', zid)
    check('Handles: dragging the square moves the zone (snapped to 10 cm)', 1.6 < z2['x'] - z['x'] < 2.4 and abs(z2['x'] * 10 - round(z2['x'] * 10)) < 1e-6, f"{z['x']:.2f} → {z2['x']:.2f}")
    c = ev(pg, '(id) => { const z = __t.e.zones.find(z => z.id === id); const c = Math.cos(z.rot), s = Math.sin(z.rot); return [z.x + z.w / 2 * c - z.h / 2 * s, z.y + z.w / 2 * s + z.h / 2 * c, z.w] }', zid)
    a = ev(pg, '([x, y]) => __t.screen(x, y)', [c[0], c[1]]); b = ev(pg, '([x, y]) => __t.screen(x, y)', [c[0] + 1, c[1]])
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=8); pg.mouse.up(); pg.wait_for_timeout(500)
    check('Handles: dragging the diamond resizes the zone', 1.5 < ev(pg, '(id) => __t.e.zones.find(z => z.id === id).w', zid) - c[2] < 2.5)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(400)
    check('Handles: a resize is one undo step', abs(ev(pg, '(id) => __t.e.zones.find(z => z.id === id).w', zid) - c[2]) < 1e-6)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    l0 = ev(pg, '__t.e.lines.length')
    pg.click('.es-tools button:text-is("Path")'); pg.wait_for_timeout(200)
    px0, py0 = ev(pg, '[__t.e.settings.plot.x0 + 2, __t.e.settings.plot.y1 + 4]')
    click_plan(pg, px0, py0); click_plan(pg, px0 + 10, py0); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    lid = ev(pg, '__t.e.lines[__t.e.lines.length - 1].id')
    check('Handles: a new path is selected with 2 points, 1 between and a move handle', ev(pg, '__t.e.lines.length') == l0 + 1 and ev(pg, '__t.v.handles ? __t.v.handles.children.length : 0') == 4)
    a = ev(pg, '([x, y]) => __t.screen(x, y)', [px0 + 5, py0]); b = ev(pg, '([x, y]) => __t.screen(x, y)', [px0 + 5, py0 + 3])
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=8); pg.mouse.up(); pg.wait_for_timeout(500)
    pts = ev(pg, '(id) => __t.e.lines.find(l => l.id === id).points', lid)
    check('Handles: dragging a yellow dot adds a bend', len(pts) == 3 and 2.2 < pts[1]['y'] - py0 < 3.8, json.dumps(pts))
    m = ev(pg, '([x, y]) => __t.screen(x, y)', [pts[1]['x'], pts[1]['y']])
    pg.mouse.click(*m); pg.wait_for_timeout(400); pg.keyboard.press('Delete'); pg.wait_for_timeout(500)
    check('Handles: click a point and press Delete to remove it (the path stays)', len(ev(pg, '(id) => __t.e.lines.find(l => l.id === id).points', lid)) == 2 and ev(pg, '__t.e.lines.length') == l0 + 1)
    check('Snap: on by default, Q turns it off', ev(pg, '__t.v.snap') is True and (pg.keyboard.press('q') or pg.wait_for_timeout(200) or ev(pg, '__t.v.snap')) is False)
    pg.keyboard.press('q')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)

    # ---------------- terrain: slope; the building stays put
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.click('.es-right button:text-is("Slope")'); pg.wait_for_timeout(1200)
    far = ev(pg, '(() => { const t = __t.e.terrain; return __t.v.env.groundAt(t.cx - t.size * 0.45, t.cy - t.size * 0.45) })()')
    inside = ev(pg, '(() => { const b = window.ramani.level.walls; const x = (b[0].a.x + b[0].b.x) / 2, y = (b[0].a.y + b[0].b.y) / 2; return __t.v.env.groundAt(x + 0.5, y + 0.5) })()')
    check('Terrain: slope the plot', abs(far) > 0.3, f'{far:.2f} m at the corner')
    check('Terrain: the ground under the building stays at its floor', abs(inside - 0.03) < 0.001 or abs(inside) < 0.001, f'{inside:.3f} m')
    pp = ev(pg, '(id) => { const o = __t.e.objects.find(o => o.id === id); return [__t.objectAt(id).position.y, __t.v.env.groundAt(__t.objectAt(id).position.x, __t.objectAt(id).position.z)] }', pid)
    check('People: still on the ground after the slope', abs(pp[0] - pp[1]) < 0.02, f'{pp[0]:.2f} vs {pp[1]:.2f}')

    # ---------------- neighbours: at most three
    pg.click('.es-tabs button:text-is("Houses")'); pg.wait_for_timeout(300)
    check('Neighbours: three by default, library says 3 of 3', '3 of 3' in pg.locator('.es-count').inner_text().lower() and pg.locator('.es-card-alt.muted').count() > 0)
    ev(pg, '(() => { const e = __t.e; e.neighbours = e.neighbours.filter(n => n.slot !== "behind"); window.ramani.commit("test: remove one") })()')
    ev(pg, '__t.v.setEnvironment(window.ramani.project.environment)')
    pg.wait_for_timeout(500)
    sel = pg.locator('.es-card select').first
    sel.select_option('behind'); pg.wait_for_timeout(800)
    check('Neighbours: add one behind the house', ev(pg, '__t.e.neighbours.length') == 3 and ev(pg, '__t.e.neighbours.some(n => n.slot === "behind")'))
    warn = ev(pg, '(() => { const n = __t.e.neighbours[0]; const d = n.distance; n.distance = -25; window.ramani.commit("test overlap"); __t.v.setEnvironment(window.ramani.project.environment); return d })()')
    pg.click('.es-tabs button:text-is("People")'); pg.wait_for_timeout(600)
    check('Neighbours: overlapping the main plot shows a warning', pg.locator('.es-warn').count() > 0, pg.locator('.es-warn').inner_text()[:80] if pg.locator('.es-warn').count() else '')
    ev(pg, '(d) => { __t.e.neighbours[0].distance = d; window.ramani.commit("test overlap back") }', warn)

    # ---------------- presets
    pg.select_option('.es-top select', 'japanese'); pg.wait_for_timeout(2500)
    jp = ev(pg, '[__t.e.settings.preset, __t.e.objects.filter(o => o.asset === "tree.maple").length, __t.e.settings.time]')
    check('Presets: apply Japanese', jp[0] == 'japanese' and jp[1] >= 1 and jp[2] == 'morning', json.dumps(jp))
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(1500)
    check('Presets: undo brings back the previous layout', ev(pg, '__t.e.settings.preset') != 'japanese')

    # ---------------- time of day, quality
    pg.click('.es-top button:text-is("Night")'); pg.wait_for_timeout(1200)
    check('Lighting: night turns the lamps on', ev(pg, '__t.v.env.root.getObjectByName("lamps").children.length') > 0 and ev(pg, '__t.e.settings.time') == 'night')
    pg.click('.es-top button:text-is("Low")'); pg.wait_for_timeout(1500)
    check('Quality: Low drops grass and stops animating people', ev(pg, '__t.v.envStats().grass') == 0 and ev(pg, '__t.v.env.animated') == 0)
    pg.click('.es-top button:text-is("Medium")'); pg.click('.es-top button:text-is("Afternoon")'); pg.wait_for_timeout(1500)

    # ---------------- visibility toggle
    pg.locator('.es-top .es-toggle', has_text='Surroundings').locator('input').uncheck(); pg.wait_for_timeout(800)
    off = ev(pg, '[__t.v.envOn, __t.v.env.root.visible]')
    pg.locator('.es-top .es-toggle', has_text='Surroundings').locator('input').check(); pg.wait_for_timeout(800)
    on = ev(pg, '[__t.v.envOn, __t.v.env.root.visible]')
    check('Visibility: surroundings off and on again', off == [False, False] and on == [True, True])

    # ---------------- people off-screen don't animate
    ev(pg, '(() => { const v = __t.v; v.camera.position.set(0, 400, 0.01); v.camera.lookAt(0, 800, 0); v.controls.enabled = false })()')
    pg.wait_for_timeout(800)
    hidden = ev(pg, '__t.v.env.animated')
    ev(pg, '(() => { __t.v.controls.enabled = true; __t.v.frameEnv() })()'); pg.wait_for_timeout(800)
    check('Performance: people out of view are not animated', hidden == 0 and ev(pg, '__t.v.env.animated') > 0, f'{hidden} animating while looking away')

    # ---------------- the building is untouched by all of the above
    check('Building: walls, openings and labels unchanged', ev(pg, '__t.levels()') == levels0)
    pg.click('.es-close'); pg.wait_for_timeout(800)
    check('Building: 3D building geometry unchanged', ev(pg, '__t.modelBox()') == model0)

    # ---------------- export, save, restore
    with pg.expect_download(timeout=60000) as d: pg.click('#glb')
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    glb = z.read(z.namelist()[0])
    js_len = int.from_bytes(glb[12:16], 'little'); gj = json.loads(glb[20:20 + js_len])
    names = [n.get('name', '') for n in gj.get('nodes', [])]
    check('Export: GLB holds the building and the surroundings', glb[:4] == b'glTF' and 'Building' in names and 'environment' in names and len(gj.get('skins', [])) > 0, f'{len(glb) // 1024} KB, {len(names)} nodes, {len(gj.get("skins", []))} skinned people')
    with pg.expect_download(timeout=20000) as d: pg.click('#save')
    saved = json.loads(open(d.value.path()).read())
    env_saved = saved['project'].get('environment')
    check('Save: the project file holds the environment', env_saved and len(env_saved['objects']) > 10 and len(env_saved['neighbours']) == 3)
    # a file with too many neighbours is cut back to three on open
    bad = json.loads(json.dumps(saved))
    bad['project']['environment']['neighbours'] += [dict(bad['project']['environment']['neighbours'][0], id='extra1'), dict(bad['project']['environment']['neighbours'][1], id='extra2')]
    open('/tmp/ramani-env.json', 'w').write(json.dumps(saved)); open('/tmp/ramani-env-bad.json', 'w').write(json.dumps(bad))
    ctx.close()

    ctx, pg, errs2 = new_page(browser)
    pg.set_input_files('#openJson', '/tmp/ramani-env.json'); pg.wait_for_timeout(1200)
    back = ev(pg, 'window.ramani.project.environment')
    check('Restore: reopening gives the same environment', back == env_saved)
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2500)
    check('Restore: the 3D shows it', ev(pg, '__t.v.envStats().objects') == len(env_saved['objects']))
    pg.set_input_files('#openJson', '/tmp/ramani-env-bad.json'); pg.wait_for_timeout(1200)
    check('Restore: a file with 5 neighbours opens with 3', ev(pg, 'window.ramani.project.environment.neighbours.length') == 3)
    # autosave keeps it too
    pg.set_input_files('#openJson', '/tmp/ramani-env.json'); pg.wait_for_timeout(800)
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1000)
    pg.click('#envBtn'); pg.wait_for_selector('.es-left'); pg.wait_for_timeout(1500)
    pg.click('.es-top button:text-is("Sunset")'); pg.wait_for_timeout(900)
    pg.reload(); pg.wait_for_timeout(1500)
    if pg.evaluate('!document.getElementById("resume").hidden'): pg.click('#resume'); pg.wait_for_timeout(1000)
    check('Autosave: the environment survives a reload', ev(pg, 'window.ramani.project.environment?.settings.time') == 'sunset')

    # ---------------- many assets: rebuild time stays reasonable
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2000)
    t = ev(pg, '''(() => {
      const e = window.ramani.project.environment, p = e.settings.plot
      for (let i = 0; i < 120; i++) e.objects.push({ id: "perf" + i, asset: i % 3 ? "tree.palm" : "plant.shrub", category: i % 3 ? "tree" : "plant", name: "t", x: p.x0 - 10 - (i % 12) * 4, y: p.y0 + Math.floor(i / 12) * 4, lift: 0, rot: i, scale: [1, 1, 1], material: null, visible: true })
      for (let i = 0; i < 25; i++) e.objects.push({ id: "pp" + i, asset: "person.man", category: "person", name: "p", x: p.x1 + 6 + (i % 5), y: p.y0 + Math.floor(i / 5) * 2, lift: 0, rot: 0, scale: [1, 1, 1], material: null, visible: true, anim: { clip: "walk", speed: 1 } })
      const t0 = performance.now(); window.ramani.viewer.setEnvironment(e); const t1 = performance.now()
      e.objects[0].x += 1; window.ramani.viewer.setEnvironment(e); const t2 = performance.now()
      return [t1 - t0, t2 - t1, window.ramani.viewer.envStats()]
    })()''')
    check('Performance: 145 more assets build in under 1.5 s (software GL)', t[0] < 1500, f'{t[0]:.0f} ms; {t[2]["objects"]} objects, {t[2]["people"]} people')
    check('Performance: moving one object rebuilds only that one', t[1] < 60, f'{t[1]:.1f} ms')
    check('No page errors', not errs and not errs2, '; '.join((errs + errs2)[:3]))
    ctx.close()
    browser.close()

passed = sum(1 for _, ok in results if ok)
print(f'\n{passed}/{len(results)} passed')
sys.exit(0 if passed == len(results) else 1)
