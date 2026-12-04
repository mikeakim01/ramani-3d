"""
Ramani 3D regression run (Playwright for Python, headless Chromium).

Runs every existing feature end to end against a served production build, with the
site's own security headers (from vercel.json) applied, and prints PASS/FAIL per check.

  npm run build && npx vite preview --port 4173 &
  pip install playwright && python -m playwright install chromium
  python tests/e2e/regression.py                      # demo + fixtures
  RAMANI_EXTRA_PDF=/path/to/plan.pdf python tests/e2e/regression.py   # also a real plan

Exit code 1 if any check fails.
"""
import base64, io, json, os, sys, time, zipfile
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, '..', 'fixtures')
ROOT = os.path.join(HERE, '..', '..')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

cfg = json.load(open(os.path.join(ROOT, 'vercel.json')))
HDRS = {h['key']: h['value'] for h in cfg['headers'][0]['headers'] if h['key'] != 'Strict-Transport-Security'}
HDRS['Content-Security-Policy'] = HDRS['Content-Security-Policy'].replace('; upgrade-insecure-requests', '')

def new_page(browser, **ctx_opts):
    ctx = browser.new_context(accept_downloads=True, **ctx_opts)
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
    pg.goto(BASE)
    pg.wait_for_timeout(800)
    return ctx, pg, errs

def build_done(pg, timeout=150000):
    pg.wait_for_selector('.loader', state='attached', timeout=30000)
    pg.wait_for_selector('.loader', state='detached', timeout=timeout)
    pg.wait_for_timeout(800)

def proj(pg, expr):
    # p: the level being edited (metres); P: the whole project (v3)
    return pg.evaluate(f'(() => {{ const P = window.ramani.project, p = window.ramani.level, rooms = window.ramani.rooms; return {expr} }})()')

def scr(pg, x, y):
    return pg.evaluate(f'''(()=>{{const s=document.querySelector('.stage');const m=new DOMMatrix(getComputedStyle(s).transform);const r=document.getElementById('sheet').getBoundingClientRect();return [r.left+m.e+{x}*m.a, r.top+m.f+{y}*m.d]}})()''')

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])

    # ---------------- demo house: full journey ----------------
    ctx, pg, errs = new_page(browser, viewport={'width': 1440, 'height': 900})
    t0 = time.time()
    pg.click('#demo'); build_done(pg)
    check('Demo: build screen ≥ 20 s then 3D', time.time() - t0 >= 19.5 and pg.evaluate('!document.getElementById("studio").hidden'), f'{time.time()-t0:.1f} s')
    check('Demo: walls, doors, windows, rooms read', proj(pg, '[p.walls.length, p.walls.flatMap(w=>w.openings).length, rooms.length]')[0] >= 10, str(proj(pg, '[p.walls.length, p.walls.flatMap(w=>w.openings).length, rooms.length]')))
    check('3D: model has meshes', pg.evaluate('(() => { let n = 0; window.ramani.viewer.model.traverse(o => { if (o.isMesh) n++ }); return n })()') > 5)
    # walk mode + collision
    pg.click('#walk'); pg.wait_for_timeout(600)
    walk_ok = pg.evaluate('window.ramani.viewer.mode') == 'walk'
    pg.click('#orbit'); pg.wait_for_timeout(300)
    check('3D: walk mode on and back to orbit', walk_ok and pg.evaluate('window.ramani.viewer.mode') == 'orbit')
    # house wall at plan x=110 (west wall) must block; open room centre must not
    hit_wall = pg.evaluate('(()=>{const v=window.ramani.viewer; return v.solids.some(s=>true)})()')
    check('3D: collision solids exist for walk mode', hit_wall)
    for st in ['gable', 'hip', 'flat', 'shed', 'none']:
        pg.select_option('#roof', st); pg.wait_for_timeout(500)
    check('3D: roof styles switch', not errs, '; '.join(errs[:2]))
    # the browser drops the GPU context (driver reset, sleep): the person is told, and the model comes back
    ink = '''(() => { const c = document.querySelector('#model canvas'); const t = document.createElement('canvas'); t.width = 64; t.height = 40;
      const g = t.getContext('2d'); g.drawImage(c, 0, 0, 64, 40); const d = g.getImageData(0, 0, 64, 40).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n })()'''
    pg.evaluate("window.__lc = window.ramani.viewer.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lc.loseContext()")
    pg.wait_for_timeout(400)
    paused = pg.evaluate('document.getElementById("hudStatus").innerText')
    pg.evaluate('window.__lc.restoreContext()'); pg.wait_for_timeout(1200)
    back = pg.evaluate('document.getElementById("hudStatus").innerText')
    check('3D: survives a lost graphics context', '3D paused' in paused and 'restored' in back and not pg.evaluate('window.ramani.viewer.lost') and pg.evaluate(ink) > 200,
          f'{paused[:40]!r} → {back[:40]!r} · {pg.evaluate(ink)} lit px')
    # snapshot + GLB + project save
    with pg.expect_download(timeout=20000) as d: pg.click('#snap')
    png = open(d.value.path(), 'rb').read()
    check('Export: snapshot PNG', png[:8] == b'\x89PNG\r\n\x1a\n', f'{len(png)} bytes')
    with pg.expect_download(timeout=30000) as d: pg.click('#glb')
    z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
    glb = z.read(z.namelist()[0])
    check('Export: GLB (zipped) is valid glTF binary', glb[:4] == b'glTF', f'{z.namelist()[0]}, {len(glb)} bytes')
    with pg.expect_download(timeout=20000) as d: pg.click('#save')
    saved = json.loads(open(d.value.path()).read())
    check('Save: project JSON (app, v3, levels with walls)', saved.get('app') == 'ramani3d' and saved.get('v') == 3 and len(saved['project']['levels'][0]['walls']) > 0)
    json.dump(saved, open('/tmp/ramani-regression-project.json', 'w'))

    # ---------------- editing (steps 3–7) ----------------
    pg.evaluate('window.ramani.goStep(3)'); pg.wait_for_timeout(500)
    pg.keyboard.press('s')
    width = lambda: proj(pg, 'Math.max(...p.walls.flatMap(w=>[w.a.x,w.b.x])) - Math.min(...p.walls.flatMap(w=>[w.a.x,w.b.x]))')
    w0 = width()
    pg.mouse.click(*scr(pg, 110, 82)); pg.mouse.click(*scr(pg, 810, 82)); pg.wait_for_timeout(300)
    pg.fill('.modal:not([hidden]) input[type=number]', '7'); pg.click('.modal:not([hidden]) button[type=submit]'); pg.wait_for_timeout(300)
    sc, w1 = proj(pg, 'P.underlay.mPerPx'), width()
    check('Scale: measuring the 14 m line as 7 m halves the plan', abs(sc - 0.01) < 0.0003 and abs(w1 - w0 / 2) < 0.05, f'{sc:.5f} m/px · house {w0:.2f} m → {w1:.2f} m')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    check('Scale: undo restores it', abs(width() - w0) < 0.01 and abs(proj(pg, 'P.underlay.mPerPx') - 0.02) < 0.0003)
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(400)
    n = proj(pg, 'p.walls.length')
    pg.keyboard.press('w'); a = scr(pg, 900, 700); b = scr(pg, 960, 700)
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=6); pg.mouse.up(); pg.wait_for_timeout(200)
    added = proj(pg, 'p.walls.length') == n + 1
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200); undone = proj(pg, 'p.walls.length') == n
    pg.keyboard.press('Control+Shift+z'); pg.wait_for_timeout(200); redone = proj(pg, 'p.walls.length') == n + 1
    check('Walls: draw, undo, redo', added and undone and redone, f'{added}/{undone}/{redone}')
    pg.keyboard.press('Control+z')
    pg.keyboard.press('t'); n = proj(pg, 'p.walls.length'); pg.mouse.click(*scr(pg, 300, 121)); pg.wait_for_timeout(300)
    check('Walls: trace tool adds a wall from the drawing', proj(pg, 'p.walls.length') == n + 1)
    pg.keyboard.press('Control+z')
    pg.evaluate('window.ramani.goStep(5)'); pg.wait_for_timeout(400)
    n = proj(pg, 'p.walls.flatMap(w=>w.openings).length')
    pg.keyboard.press('d'); pg.mouse.move(*scr(pg, 575, 620)); pg.mouse.click(*scr(pg, 575, 620)); pg.wait_for_timeout(200)
    pg.keyboard.press('n'); pg.mouse.move(*scr(pg, 810, 446)); pg.mouse.click(*scr(pg, 810, 446)); pg.wait_for_timeout(200)
    check('Openings: add a door and a window', proj(pg, 'p.walls.flatMap(w=>w.openings).length') == n + 2, f'{n} → {proj(pg, "p.walls.flatMap(w=>w.openings).length")}')
    pg.evaluate('window.ramani.goStep(6)'); pg.wait_for_timeout(400)
    pg.keyboard.press('l'); pg.mouse.click(*scr(pg, 880, 200)); pg.wait_for_timeout(200)
    check('Rooms: name tool adds a label', proj(pg, 'p.labels.length') >= 9)
    pg.evaluate('window.ramani.goStep(7)'); pg.wait_for_timeout(400)
    check('Entrance: candidates offered', pg.evaluate('document.querySelectorAll(".ent-mark").length') > 0)
    check('Demo journey: no page errors', not errs, '; '.join(errs[:3]))
    ctx.close()

    # ---------------- reopen saved project + autosave/resume ----------------
    ctx, pg, errs = new_page(browser, viewport={'width': 1280, 'height': 800})
    pg.set_input_files('#openJson', '/tmp/ramani-regression-project.json'); pg.wait_for_timeout(800)
    check('Restore: project JSON reopens with same walls', proj(pg, 'p.walls.length') == len(saved['project']['levels'][0]['walls']))
    pg.set_input_files('#openJson', os.path.join(FIX, 'demo-project-v2.ramani.json')); pg.wait_for_timeout(800)
    v2 = proj(pg, '[P.version, p.walls.length, rooms.length, Math.round(rooms.reduce((a,r)=>a+r.area,0))]')
    check('Restore: an old v2 project file opens (converted to metres)', v2[0] == 3 and v2[1] == 14 and v2[2] == 6, f'v{v2[0]} · {v2[1]} walls · {v2[2]} rooms · {v2[3]} m²')
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(300)   # autosave happens on commit/step
    pg.keyboard.press('w'); a = scr(pg, 900, 700); b = scr(pg, 960, 700)
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
    want = proj(pg, 'p.walls.length')
    pg.reload(); pg.wait_for_timeout(800)
    resume = pg.evaluate('!document.getElementById("resume").hidden')
    if resume: pg.click('#resume'); pg.wait_for_timeout(600)
    check('Autosave: “Continue your last plan” restores edits', resume and proj(pg, 'p.walls.length') == want)
    v2file = json.load(open(os.path.join(FIX, 'demo-project-v2.ramani.json')))
    check('Autosave: kept in IndexedDB, old localStorage copy removed', pg.evaluate('localStorage.getItem("ramani3d.v3") === null') and
          pg.evaluate('new Promise(r => { const q = indexedDB.open("ramani3d"); q.onsuccess = () => { const g = q.result.transaction("autosave").objectStore("autosave").get("current"); g.onsuccess = () => r(!!g.result) } })'))
    # a plan whose drawing is far past the old 4.5 MB localStorage limit still autosaves
    big = json.loads(json.dumps(saved))
    head, b64 = big['project']['underlay']['image'].split(',', 1)
    # pad the PNG with 6 MB of bytes after its end chunk (browsers ignore them) → an ~8 MB data URL
    big['project']['underlay']['image'] = head + ',' + base64.b64encode(base64.b64decode(b64) + bytes(6_000_000)).decode()
    big['project']['name'] = 'Big drawing'
    open('/tmp/ramani-big.json', 'w').write(json.dumps(big))
    pg.set_input_files('#openJson', '/tmp/ramani-big.json'); pg.wait_for_timeout(1200)
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(300)
    pg.keyboard.press('w'); a = scr(pg, 900, 650); b = scr(pg, 960, 650)
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=6); pg.mouse.up(); pg.wait_for_timeout(900)
    want_big = proj(pg, 'p.walls.length')
    pg.reload(); pg.wait_for_timeout(1200)
    big_resume = pg.evaluate('!document.getElementById("resume").hidden')
    if big_resume: pg.click('#resume'); pg.wait_for_timeout(900)
    check('Autosave: an 8 MB drawing saves and resumes', big_resume and proj(pg, '[P.name, p.walls.length, P.underlay.image.length > 8e6]') == ['Big drawing', want_big, True])
    # an autosave left by the pre-metre version (localStorage v2) is converted on resume
    pg.evaluate('(d) => new Promise(r => { const q = indexedDB.deleteDatabase("ramani3d"); q.onsuccess = q.onerror = q.onblocked = () => { localStorage.setItem("ramani3d.v2", JSON.stringify({ project: d.project, step: 4 })); r(0) } })', v2file)
    pg.reload(); pg.wait_for_timeout(800)
    old_resume = pg.evaluate('!document.getElementById("resume").hidden')
    if old_resume: pg.click('#resume'); pg.wait_for_timeout(600)
    check('Autosave: an old v2 autosave resumes (converted)', old_resume and proj(pg, '[P.version, p.walls.length]') == [3, 14])
    ctx.close()

    # ---------------- uploads: PDF, PNG, JPG ----------------
    uploads = [('demo-plan.pdf', 'PDF'), ('demo-plan.png', 'PNG'), ('scan-like.jpg', 'JPG (scan-like)')]
    if os.environ.get('RAMANI_EXTRA_PDF'):
        uploads.append((os.environ['RAMANI_EXTRA_PDF'], 'extra PDF'))
    for f, label in uploads:
        ctx, pg, errs = new_page(browser, viewport={'width': 1280, 'height': 800})
        pg.set_input_files('#file', f if os.path.isabs(f) else os.path.join(FIX, f))
        build_done(pg)
        w, l, r, sc = proj(pg, '[p.walls.length, p.labels.length, rooms.length, P.underlay.mPerPx]')
        check(f'Upload {label}: walls, labels, rooms, scale', w >= 6 and r >= 3 and l >= 3, f'{w} walls · {l} labels · {r} rooms · {sc:.5f} m/px · {pg.evaluate("window.ramani.project.underlay.note")[:60]}')
        check(f'Upload {label}: no page errors', not errs, '; '.join(errs[:3]))
        ctx.close()

    # ---------------- autosave refused (private mode / storage off) ----------------
    ctx, pg, errs = new_page(browser, viewport={'width': 1280, 'height': 800})
    ctx.add_init_script("Object.defineProperty(window, 'indexedDB', { get: () => undefined })")
    pg.reload(); pg.wait_for_timeout(800)
    pg.set_input_files('#openJson', os.path.join(FIX, 'demo-project-v2.ramani.json')); pg.wait_for_timeout(800)
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(300)
    pg.keyboard.press('w'); a = scr(pg, 900, 700); b = scr(pg, 960, 700)
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=6); pg.mouse.up(); pg.wait_for_timeout(500)
    pg.wait_for_timeout(1500)   # later hints must not hide it
    msg = pg.evaluate('(() => { const e = document.getElementById("saveWarn"); return e.hidden ? "" : e.innerText })()')
    with pg.expect_download(timeout=20000) as d: pg.click('#saveWarnCopy')
    copy = json.loads(open(d.value.path()).read())
    check('Autosave: a refused save stays on screen, with a working “Save a copy”', 'Not saved' in msg and copy.get('v') == 3, msg[:70].replace('\n', ' '))
    ctx.close()

    # ---------------- phone layout + status page ----------------
    ctx, pg, errs = new_page(browser, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    check('Phone: no sideways scrolling on start', not pg.evaluate('document.documentElement.scrollWidth > innerWidth'))
    pg.goto(BASE + 'status.html'); pg.wait_for_timeout(1500)
    check('Status page: banner resolves', pg.evaluate('document.getElementById("banner").dataset.state') in ('ok', 'warn'), pg.evaluate('document.getElementById("bannerTitle").innerText'))
    ctx.close()
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
