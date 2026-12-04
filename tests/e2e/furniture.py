"""
Furniture in the Environment Studio: the Interior tab (pieces built in code) and the Storage
tab (racks from a model file), against the production build:

    npm run build && npx vite preview --port 4173 &
    python tests/e2e/furniture.py

Interior: the tab, thumbnails, placing a sofa and a rug in the house, finishes, walk-mode
solidity (a rug can be walked over). Racks: the tab and thumbnails, placing outside and
inside, the real model replacing the loading box, finishes, turning, solidity, save/restore
and GLB export.
"""
import io, json, os, sys, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# reuse the Studio suite's helpers without running it
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'environment.py')).read()
exec(src.split('with sync_playwright() as p:')[0])

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx, pg, errs = new_page(browser)
    pg.set_input_files('#openJson', os.path.join(FIX, 'demo-project-v2.ramani.json')); pg.wait_for_timeout(900)
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1500)
    pg.click('#envBtn'); pg.wait_for_selector('.es-left', timeout=30000); pg.wait_for_timeout(2000)

    # ---------------- library
    pg.click('.es-tabs button:text-is("Storage")'); pg.wait_for_timeout(300)
    names = pg.locator('.es-card-main').evaluate_all('els => els.map(e => e.title)')
    check('Library: a Storage tab with the five racks', len(names) == 5 and any(n.startswith('Heavy-duty shelf') for n in names), str([n.split(' — ')[0] for n in names]))
    pg.wait_for_function('() => document.querySelectorAll(".es-card-main img").length >= 5', timeout=60000)
    # a thumbnail of the real model has much more detail than the loading box: compare encoded sizes
    sizes = pg.locator('.es-card-main img').evaluate_all('els => els.map(e => e.src.length)')
    check('Library: each rack has a rendered thumbnail', len(sizes) == 5 and min(sizes) > 6000, str(sizes))

    # ---------------- place one in the garden
    n0 = ev(pg, '__t.e.objects.length')
    pg.click('.es-card-main[title^="Heavy-duty shelf"]'); pg.wait_for_timeout(200)
    px, py = ev(pg, '[__t.e.settings.plot.x0 + 3, __t.e.settings.plot.y1 - 3]')
    click_plan(pg, px, py)
    o = ev(pg, '__t.e.objects[__t.e.objects.length - 1]')
    check('Place: click the ground to add a rack', ev(pg, '__t.e.objects.length') == n0 + 1 and o['asset'] == 'storage.heavy' and o['category'] == 'furniture', o['name'])
    rid = o['id']
    pg.wait_for_function(f'() => {{ const m = window.ramani.viewer.env.objectOf("object", "{rid}")?.children[0]; return m && !m.userData.placeholder }}', timeout=30000)
    info = ev(pg, '''(id) => { const ob = __t.objectAt(id); const m = ob.children[0]; const b = new (ob.position.constructor)();
        const box = new (window.ramani.viewer.camera.position.constructor)(); return { tris: m.geometry.index ? m.geometry.index.count / 3 : 0, y: ob.position.y } }''', rid)
    size = ev(pg, '''(id) => { const ob = __t.objectAt(id); const g = ob.children[0].geometry; g.computeBoundingBox(); const b = g.boundingBox; return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z, b.min.y] }''', rid)
    check('Model: the real rack replaces the loading box', info['tris'] > 100, f"{info['tris']:.0f} triangles")
    check('Model: true size 1.70 × 1.80 × 0.73 m, standing on the ground', abs(size[0] - 1.695) < 0.01 and abs(size[1] - 1.8) < 0.01 and abs(size[2] - 0.727) < 0.01 and abs(size[3]) < 0.005
          and abs(info['y'] - ev(pg, f'__t.v.env.groundAt({px}, {py})')) < 0.005, ' × '.join(f'{v:.2f}' for v in size[:3]))

    # ---------------- finish, turn
    sw = pg.locator('.es-right button[title="Blue enamel"], .es-right [aria-label="Blue enamel"]')
    if sw.count():
        sw.first.click(); pg.wait_for_timeout(500)
    else:
        ev(pg, '(id) => { const o = __t.e.objects.find(o => o.id === id); o.material = "metal.blue"; window.ramani.commit("finish") }', rid); pg.wait_for_timeout(500)
    col = ev(pg, '(id) => __t.objectAt(id).children[0].material.color.getHexString()', rid)
    check('Finish: choose Blue enamel', ev(pg, '(id) => __t.e.objects.find(o => o.id === id).material', rid) == 'metal.blue' and col == '2f5f8f', f'#{col}')
    r0 = ev(pg, '(id) => __t.e.objects.find(o => o.id === id).rot', rid)
    check('Place: a rack is placed square (a whole number of quarter turns)', abs(r0 / (3.141592653589793 / 2) - round(r0 / (3.141592653589793 / 2))) < 1e-6, f'{r0:.3f} rad')
    pg.click('.es-right button[title="Turn 90° left"]'); pg.wait_for_timeout(400)
    r1 = ev(pg, '(id) => __t.e.objects.find(o => o.id === id).rot', rid)
    check('Turn: the ↺ button turns it a quarter', abs(r1 - r0 - 1.5708) < 0.01, f'{r0:.3f} → {r1:.3f}')

    # ---------------- indoors: on the ground-floor slab
    b = ev(pg, '(() => { const v = window.ramani.viewer; return v.env.building })()')
    # the middle of the first room the 3D view furnishes by itself
    ix, iy = ev(pg, '''() => { const v = window.ramani.viewer, o = v.origin; let c = null;
        v.model.traverse(g => { const r = g.userData.furnZone; if (r && !c) c = [(r.x0 + r.x1) / 2 - o.x, (r.z0 + r.z1) / 2 - o.z] }); return c }''')
    ev(pg, f'(id) => {{ const o = __t.e.objects.find(o => o.id === id); o.x = {ix}; o.y = {iy}; window.ramani.commit("move") }}', rid); pg.wait_for_timeout(600)
    y_in = ev(pg, '(id) => __t.objectAt(id).position.y', rid)
    check('Indoors: a rack inside the house stands on the floor', abs(y_in - 0.03) < 0.005, f'{y_in:.3f} m')

    zones = ev(pg, '''([x, y]) => { const v = window.ramani.viewer, o = v.origin, X = x + o.x, Z = y + o.z; const out = [];
        v.model.traverse(g => { const r = g.userData.furnZone; if (r) out.push([X > r.x0 && X < r.x1 && Z > r.z0 && Z < r.z1, g.visible]) }); return out }''', [ix, iy])
    inside = [z for z in zones if z[0]]
    check("Indoors: the room's automatic furniture steps aside for it", len(inside) >= 1 and not any(z[1] for z in inside) and all(z[1] for z in zones if not z[0]), f'{len(zones)} furnished rooms, {len(inside)} under the rack')

    # ---------------- solid in walk mode
    hits = ev(pg, f'''(() => {{ const v = window.ramani.viewer; const s = v.solidsOf(window.ramani.project.environment); const o = v.origin;
        return s.filter(q => Math.abs(q.cx - ({ix} + o.x)) < 0.01 && Math.abs(q.cz - ({iy} + o.z)) < 0.01).map(q => [q.hl, q.ht]) }})()''')
    check('Walk: the rack is solid (its footprint blocks walking)', len(hits) == 1 and abs(hits[0][0] - 0.85) < 0.01 and abs(hits[0][1] - 0.365) < 0.01, str(hits))

    # ---------------- interior furniture
    pg.click('.es-tabs button:text-is("Interior")'); pg.wait_for_timeout(300)
    cards = pg.locator('.es-card-main').evaluate_all('els => els.map(e => e.title.split(":")[0])')
    check('Interior: a tab with the furniture for every room', len(cards) >= 35 and all(any(c.startswith(n) for c in cards) for n in ['Sofa, 3 seats', 'King bed', 'Fridge-freezer', 'Toilet', 'Desk with monitor', 'Car (saloon)']), f'{len(cards)} pieces')
    pg.wait_for_function('() => document.querySelectorAll(".es-card-main img").length >= 8', timeout=60000)
    check('Interior: thumbnails render', pg.locator('.es-card-main img').count() >= 8)
    n1 = ev(pg, '__t.e.objects.length')
    pg.click('.es-card-main[title^="Sofa, 3 seats"]'); pg.wait_for_timeout(200)
    click_plan(pg, px + 4, py)
    so = ev(pg, '__t.e.objects[__t.e.objects.length - 1]')
    check('Interior: place a sofa', ev(pg, '__t.e.objects.length') == n1 + 1 and so['asset'] == 'int.sofa3' and so['category'] == 'furniture')
    sid = so['id']
    ev(pg, '([id, x, y]) => { const o = __t.e.objects.find(o => o.id === id); o.x = x; o.y = y; window.ramani.commit("move") }', [sid, ix + 2, iy]); pg.wait_for_timeout(500)
    check('Interior: the sofa stands on the floor indoors', abs(ev(pg, '(id) => __t.objectAt(id).position.y', sid) - 0.03) < 0.005)
    pg.click('.es-right button[title="Brown leather"]'); pg.wait_for_timeout(500)
    cols = ev(pg, '(id) => { const s = new Set(); __t.objectAt(id).traverse(m => { if (m.isMesh) s.add(m.material.color.getHexString()) }); return [...s] }', sid)
    check('Interior: choose a finish (brown leather)', ev(pg, '(id) => __t.e.objects.find(o => o.id === id).material', sid) == 'leather.brown' and '6b4128' in cols, str(cols))
    ev(pg, '([x, y]) => { __t.e.objects.push({ id: "rug1", asset: "int.rug", category: "furniture", name: "Rug", x, y, lift: 0, rot: 0, scale: [1, 1, 1], material: null, visible: true }); window.ramani.commit("rug") }', [ix - 2, iy]); pg.wait_for_timeout(500)
    solid = ev(pg, '''([a, b, y]) => { const v = window.ramani.viewer, o = v.origin, s = v.solidsOf(window.ramani.project.environment);
        const at = (x) => s.some(q => Math.abs(q.cx - (x + o.x)) < 0.01 && Math.abs(q.cz - (y + o.z)) < 0.01); return [at(a), at(b)] }''', [ix + 2, ix - 2, iy])
    check('Walk: a sofa blocks walking, a rug does not', solid == [True, False], str(solid))

    # ---------------- save and restore; export
    pg.click('.es-close'); pg.wait_for_timeout(800)
    with pg.expect_download(timeout=20000) as d: pg.click('#save')
    saved = json.loads(open(d.value.path()).read())
    rack = [x for x in saved['project']['environment']['objects'] if x['id'] == rid]
    check('Save: the rack is in the project file with its finish', len(rack) == 1 and rack[0]['material'] == 'metal.blue')
    open('/tmp/ramani-furniture.json', 'w').write(json.dumps(saved))
    pg.reload(); pg.wait_for_timeout(1200)
    pg.set_input_files('#openJson', '/tmp/ramani-furniture.json'); pg.wait_for_timeout(1200)
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1500)
    pg.wait_for_function(f'() => {{ const m = window.ramani.viewer.env.objectOf("object", "{rid}")?.children[0]; return m && !m.userData.placeholder }}', timeout=30000)
    check('Restore: reopening the file shows the rack and the sofa again', ev(pg, f'["{rid}", "{sid}"].every(id => window.ramani.project.environment.objects.some(o => o.id === id))'))
    with pg.expect_download(timeout=60000) as d: pg.click('#glb')
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    glb = z.read(z.namelist()[0])
    js_len = int.from_bytes(glb[12:16], 'little'); gj = json.loads(glb[20:20 + js_len])
    names = [n.get('name', '') for n in gj.get('nodes', [])]
    check('Export: the 3D file includes the rack', any(n.startswith('Heavy-duty shelf') for n in names), f'{len(names)} nodes')

    check('No page errors', not errs, '; '.join(errs[:3]))
    browser.close()

ok = sum(1 for r in results if r[1])
print(f'\n{ok}/{len(results)} passed')
sys.exit(0 if ok == len(results) else 1)
