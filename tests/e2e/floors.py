"""
Ramani 3D floors and stairs (Playwright for Python, headless Chromium).

  npm run build && npx vite preview --port 4173 &
  python tests/e2e/floors.py

Adds a first floor, draws a stair, switches floors, changes floor settings, checks the
3D floor picker, walk-mode climbing, the Studio's floor picker, the drawings dialog
and that nothing errors (saving round-trips are in the unit tests). Exit code 1 if any check fails.
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

def proj(pg, expr):
    return pg.evaluate(f'(() => {{ const P = window.ramani.project, p = window.ramani.level, rooms = window.ramani.rooms; return {expr} }})()')

def scr(pg, x, y):
    return pg.evaluate(f'''(()=>{{const s=document.querySelector('.stage');const m=new DOMMatrix(getComputedStyle(s).transform);const r=document.getElementById('sheet').getBoundingClientRect();return [r.left+m.e+{x}*m.a, r.top+m.f+{y}*m.d]}})()''')

def scr_m(pg, x, y):
    k = proj(pg, 'P.underlay.mPerPx')
    return scr(pg, x / k, y / k)

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    ctx.route('**/api/health', lambda r: r.fulfill(json={'ok': True, 'ai': False}))
    ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.wait_for_timeout(800)
    pg.click('#demo')
    pg.wait_for_selector('.loader', state='attached', timeout=30000)
    pg.wait_for_selector('.loader', state='detached', timeout=150000)
    pg.wait_for_timeout(600)

    # ---------------- add a floor ----------------
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(400)
    check('Floor bar shows on the walls step', pg.is_visible('#floorBar'))
    ground_walls = proj(pg, 'p.walls.length')
    pg.click('#floorBar button:has-text("+ Floor")'); pg.wait_for_timeout(200)
    check('Add floor: a dialog with four ways to start', pg.locator('.modal input[name=from]').count() == 4)
    pg.click('.modal button:has-text("Add floor")'); pg.wait_for_timeout(500)
    lv = proj(pg, '({ n: P.levels.length, a: P.active, name: p.name, el: p.elevation, walls: p.walls.length, doors: p.walls.flatMap(w => w.openings).filter(o => o.kind === "door").length })')
    check('Add floor: the first floor, active, 3.1 m up', lv['n'] == 2 and lv['a'] == 1 and lv['name'] == 'First floor' and abs(lv['el'] - 3.1) < 0.2, str(lv))
    check('Add floor: outside walls carried up, doors made windows', 0 < lv['walls'] < ground_walls and lv['doors'] == 0, str(lv))
    check('Floor bar lists both floors, top first', pg.eval_on_selector_all('#floorBar select option', 'o => o.map(x => x.textContent)')[0].startswith('First floor'))

    # ---------------- stairs ----------------
    pg.select_option('#floorBar select', '0'); pg.wait_for_timeout(300)
    check('Switching floor', proj(pg, 'P.active') == 0 and proj(pg, 'p.walls.length') == ground_walls)
    lr = proj(pg, '(p.labels.find(l => /living/i.test(l.name)) || p.labels[0]).p')
    pg.keyboard.press('u'); pg.wait_for_timeout(100)
    check('Stair tool on U', pg.evaluate('window.ramani.editor.tool') == 'stair')
    a = scr_m(pg, lr['x'] + 0.6, lr['y'] + 1.4); b = scr_m(pg, lr['x'] + 0.6, lr['y'] - 0.4)
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(b[0], b[1], steps=8)
    check('Stair tool: a ghost while dragging', pg.locator('.overlay .stair.draft').count() == 1)
    pg.mouse.up(); pg.wait_for_timeout(300)
    st = proj(pg, '(p.stairs || [])[0]')
    check('Stair tool: adds a stair pointing up the sheet', st is not None and abs(st['dir'] + 1.5708) < 0.01, str(st))
    insp = pg.inner_text('#inspect')
    check('Stair inspector: risers, going and the floor it climbs to', 'selected stair' in insp.lower() and 'risers of' in insp and 'first floor' in insp, insp[:200])
    check('Stair drawn on the plan with UP', 'UP' in pg.text_content('.overlay .stair:not(.draft)'))
    pg.select_option('#inspect label:has-text("Type") select', 'u'); pg.wait_for_timeout(200)
    check('Stair inspector: turn into a U stair', proj(pg, 'p.stairs[0].kind') == 'u')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    check('Undo puts the straight stair back', proj(pg, 'p.stairs[0].kind') == 'straight')
    x0 = proj(pg, 'p.stairs[0].x')
    pg.evaluate('window.ramani.editor.select({ kind: "stair", id: window.ramani.level.stairs[0].id })')
    pg.locator('#sheet').focus() if pg.locator('#sheet').count() else None
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(150)
    check('Arrow keys nudge the stair', abs(proj(pg, 'p.stairs[0].x') - x0) > 0.005, f"{x0} -> {proj(pg, 'p.stairs[0].x')}")

    # the floor above shows it coming up, dashed, DN
    pg.select_option('#floorBar select', '1'); pg.wait_for_timeout(300)
    check('The floor above shows the stair arriving (DN)', pg.locator('.overlay .stair.below').count() == 1 and 'DN' in pg.text_content('.overlay .stair.below'))

    # ---------------- floor settings ----------------
    pg.click('#floorBar button:has-text("Floor settings")'); pg.wait_for_timeout(200)
    flds = pg.locator('.modal input[type=number]')
    flds.nth(1).fill('2.8')
    pg.click('.modal button:has-text("Save")'); pg.wait_for_timeout(300)
    check('Floor settings: wall height saved', abs(proj(pg, 'p.wallHeight') - 2.8) < 1e-6)
    pg.click('#floorBar button:has-text("Floor settings")'); pg.wait_for_timeout(200)
    pg.locator('.modal input[type=number]').nth(3).fill('0.5')
    w0 = proj(pg, 'p.walls[0].a.x')
    pg.click('.modal button:has-text("Save")'); pg.wait_for_timeout(300)
    check('Floor settings: moving the floor moves its walls', abs(proj(pg, 'p.walls[0].a.x') - w0 - 0.5) < 1e-6)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)

    # ---------------- 3D ----------------
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2500)
    check('3D: floor picker shown for two floors', pg.is_visible('#floorShowWrap'))
    opts = pg.eval_on_selector_all('#floorShow option', 'o => o.map(x => x.value)')
    check('3D: all floors, ground only, up to the first', opts == ['all', '0', '1'], str(opts))
    groups = pg.evaluate('(() => { const v = window.ramani.viewer; let n = 0; v.scene.traverse(o => { if (o.userData && o.userData.level !== undefined && o.isGroup) n++ }); return n })()')
    pg.select_option('#floorShow', '0'); pg.wait_for_timeout(1200)
    hidden = pg.evaluate('(() => { const v = window.ramani.viewer; let vis = []; v.scene.traverse(o => { if (o.isGroup && o.userData && o.userData.level !== undefined) vis.push([o.userData.level, o.visible]) }); return vis })()')
    check('3D: "ground only" hides the floor above', len(hidden) >= 2 and all(v == (l == 0) for l, v in hidden), str(hidden))
    pg.select_option('#floorShow', 'all'); pg.wait_for_timeout(1000)

    # walk: start on the ground, climb the stair
    climbed = pg.evaluate('''(() => {
      const v = window.ramani.viewer, P = window.ramani.project
      v.setMode('walk')
      const st = P.levels[0].stairs[0]
      return { level: v.walkLevel, has: typeof v.setWalkLevel === 'function' }
    })()''')
    check('Walk mode starts on the ground floor', climbed['level'] in (0, None) and climbed['has'], str(climbed))
    pg.evaluate("window.ramani.viewer.setMode('orbit')")

    # ---------------- Studio: furnish the first floor ----------------
    pg.click('#envBtn'); pg.wait_for_selector('.es-left', timeout=30000); pg.wait_for_timeout(2000)
    has_floor = pg.locator('.es-top select[aria-label="Floor to furnish"]').count() == 1
    check('Studio: a floor picker for two floors', has_floor)
    if has_floor:
        pg.select_option('.es-top select[aria-label="Floor to furnish"]', '1'); pg.wait_for_timeout(1200)
        n0 = proj(pg, 'P.environment.objects.length')
        r = pg.evaluate('''(() => { const v = window.ramani.viewer; const b = v.el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] })()''')
        # place a sofa by clicking it in the library then the view
        pg.click('.es-tabs button:text-is("Interior")'); pg.wait_for_timeout(300)
        lib = pg.locator('.es-card-main').first
        if lib.count():
            lib.click(); pg.wait_for_timeout(200)
            pg.mouse.click(*r); pg.wait_for_timeout(600)
            o = proj(pg, 'P.environment.objects[P.environment.objects.length - 1]')
            check('Studio: furniture placed on the first floor stands at its level', proj(pg, 'P.environment.objects.length') == n0 + 1 and abs(o['lift'] - proj(pg, 'P.levels[1].elevation')) < 0.01, str(o and o['lift']))
        else:
            check('Studio: interior library button found', False)
        pg.click('.es-close'); pg.wait_for_timeout(800)

    # ---------------- drawings ----------------
    pg.click('#drawings'); pg.wait_for_timeout(300)
    check('Drawings: both floors offered', pg.locator('#drawLevels input').count() == 2)
    pg.keyboard.press('Escape')

    # ---------------- climbing the stair in walk mode ----------------
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(300)
    pg.evaluate("""(() => {
      const P = window.ramani.project
      P.active = 0
      const g = P.levels[0]
      // a clear run: only the outside walls downstairs, a straight stair along +x
      const key = (w) => [w.a.x, w.a.y, w.b.x, w.b.y].map(n => n.toFixed(2)).join(',')
      const up = new Set(P.levels[1].walls.map(key))
      g.walls = g.walls.filter(w => up.has(key(w)))
      const xs = g.walls.flatMap(w => [w.a.x, w.b.x]), ys = g.walls.flatMap(w => [w.a.y, w.b.y])
      g.stairs = [{ id: 'climb', x: Math.min(...xs) + 1.5, y: (Math.min(...ys) + Math.max(...ys)) / 2, dir: 0, width: 1.1, kind: 'straight' }]
      window.ramani.commit('test stair')
    })()""")
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2500)
    pg.evaluate("""(() => {
      const v = window.ramani.viewer
      v.setMode('walk')
      const st = window.ramani.project.levels[0].stairs[0]
      v.camera.position.x = st.x - 0.3 + v.origin.x
      v.camera.position.z = st.y + v.origin.z
      v.yaw = -Math.PI / 2
      v.walkInput.f = 1
    })()""")
    ys = []
    # headless frames are slow: walk until past the top of the stair (or give up)
    end = proj(pg, 'P.levels[0].stairs[0].x') + 5.2
    for _ in range(160):
        pg.wait_for_timeout(500)
        ys.append(pg.evaluate('[+window.ramani.viewer.camera.position.y.toFixed(2), window.ramani.viewer.walkLevel, +(window.ramani.viewer.camera.position.x - window.ramani.viewer.origin.x).toFixed(2)]'))
        if ys[-1][2] > end or (len(ys) > 6 and ys[-1] == ys[-6]): break
    pg.evaluate('window.ramani.viewer.walkInput.f = 0')
    top = proj(pg, 'P.levels[1].elevation')
    check('Walk: climbs the stair step by step', len({y for y, _, _ in ys}) > 4 and max(y for y, _, _ in ys) > top, str(ys[::6]))
    check('Walk: at the top you are on the first floor', ys[-1][1] == 1 and abs(ys[-1][0] - ys[-2][0]) < 0.01, str(ys[-3:]))
    pg.evaluate("window.ramani.viewer.setMode('orbit')")

    check('No page errors', not errs, '; '.join(errs[:3]))
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
