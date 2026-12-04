"""
Ramani 3D plan-editing tools (Playwright for Python, headless Chromium).

  npm run build && npx vite preview --port 4173 &
  python tests/e2e/tools.py

Typed wall lengths, angle readout, arrow-key nudging, door and window gaps with
centring, and the tape measure. Exit code 1 if any check fails.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

def proj(pg, expr):
    return pg.evaluate(f'(() => {{ const P = window.ramani.project, p = window.ramani.level, rooms = window.ramani.rooms; return {expr} }})()')

def scr(pg, x, y):
    """screen point of a drawing pixel"""
    return pg.evaluate(f'''(()=>{{const s=document.querySelector('.stage');const m=new DOMMatrix(getComputedStyle(s).transform);const r=document.getElementById('sheet').getBoundingClientRect();return [r.left+m.e+{x}*m.a, r.top+m.f+{y}*m.d]}})()''')

def scr_m(pg, x, y):
    """screen point of a plan point in metres"""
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

    # ---------------- walls: typed length, angle, Enter ends the run ----------------
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(400)
    n = proj(pg, 'p.walls.length')
    pg.keyboard.press('w')
    a = scr(pg, 950, 300); b = scr(pg, 880, 300)
    pg.mouse.move(*a); pg.mouse.click(*a); pg.wait_for_timeout(100)
    pg.mouse.move(b[0], b[1], steps=5); pg.wait_for_timeout(100)
    tag = pg.evaluate('document.querySelector(".overlay .measure-tag text")?.textContent || ""')
    check('Wall tool: tag shows length and angle', '°' in tag and ' m' in tag, repr(tag))
    pg.keyboard.type('3.5')
    tag = pg.evaluate('document.querySelector(".overlay .measure-tag text")?.textContent || ""')
    check('Wall tool: the typed length shows while typing', tag.startswith('3.5'), repr(tag))
    pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    w = proj(pg, 'p.walls[p.walls.length - 1]')
    L = ((w['b']['x'] - w['a']['x']) ** 2 + (w['b']['y'] - w['a']['y']) ** 2) ** 0.5
    check('Wall tool: typed 3.5 + Enter adds an exact 3.50 m wall', proj(pg, 'p.walls.length') == n + 1 and abs(L - 3.5) < 1e-6 and abs(w['a']['y'] - w['b']['y']) < 1e-6, f'{L:.4f} m')
    # keep going down: type 2 + Enter
    c = scr_m(pg, w['b']['x'], w['b']['y'] + 1.5)
    pg.mouse.move(c[0], c[1], steps=5); pg.keyboard.type('2'); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    w2 = proj(pg, 'p.walls[p.walls.length - 1]')
    check('Wall tool: the run continues from the typed end', abs(w2['a']['x'] - w['b']['x']) < 1e-6 and abs(w2['b']['y'] - w2['a']['y'] - 2) < 1e-6)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(100)   # nothing typed: ends the run
    pg.mouse.move(c[0] + 40, c[1] + 40, steps=3)
    check('Wall tool: Enter with nothing typed ends the run', not pg.evaluate('!!document.querySelector(".overlay .wall.draft")'))
    pg.keyboard.press('Backspace')   # nothing selected, nothing typed: no harm
    check('Wall tool: Backspace with no run deletes nothing', proj(pg, 'p.walls.length') == n + 2)

    # ---------------- nudge ----------------
    pg.keyboard.press('v')
    mid = scr_m(pg, (w['a']['x'] + w['b']['x']) / 2, w['a']['y'])
    pg.mouse.click(*mid); pg.wait_for_timeout(200)
    sel_ok = pg.evaluate('window.ramani.editor.sel?.kind') == 'wall'
    y0 = proj(pg, f'p.walls.find(x => Math.abs(x.a.y - {w["a"]["y"]}) < 1e-6 && Math.abs(x.a.x - {w["a"]["x"]}) < 1e-6)?.a.y')
    pg.keyboard.press('ArrowDown'); pg.keyboard.press('Shift+ArrowDown'); pg.wait_for_timeout(700)
    sid = pg.evaluate('window.ramani.editor.sel?.id')
    y1 = proj(pg, f'p.walls.find(x => x.id === "{sid}").a.y')
    joined = proj(pg, f'p.walls.find(x => x.id === "{sid}").b.y') - proj(pg, f'p.walls[p.walls.length - 1].a.y')
    check('Nudge: arrows move the selected wall 5 cm, Shift 50 cm', sel_ok and abs(y1 - y0 - 0.55) < 1e-6, f'{y0} → {y1}')
    check('Nudge: the joined wall follows', abs(joined) < 1e-6)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    check('Nudge: one undo step per burst', abs(proj(pg, f'p.walls.find(x => x.id === "{sid}").a.y') - y0) < 1e-6)

    # ---------------- tape measure ----------------
    pg.keyboard.press('Escape')
    sc0 = proj(pg, 'P.underlay.mPerPx')
    pg.keyboard.press('m')
    t0 = scr(pg, 850, 450); t1 = scr(pg, 950, 450)
    pg.mouse.move(*t0); pg.mouse.click(*t0); pg.mouse.move(t1[0], t1[1], steps=5); pg.mouse.click(*t1); pg.wait_for_timeout(200)
    tape = pg.evaluate('document.querySelector(".overlay .measure-tag text")?.textContent || ""')
    check('Tape measure: two clicks 100 px apart read 2.00 m', tape.startswith('2.00 m') and pg.evaluate('!!document.querySelector(".overlay .tape")'), repr(tape))
    check('Tape measure: does not change the scale', proj(pg, 'P.underlay.mPerPx') == sc0)
    t2 = scr(pg, 950, 500)
    pg.mouse.move(*t0); pg.mouse.down(); pg.mouse.move(t2[0], t2[1], steps=6); pg.mouse.up(); pg.wait_for_timeout(200)
    tape = pg.evaluate('document.querySelector(".overlay .measure-tag text")?.textContent || ""')
    import re
    nums = [float(v) for v in re.findall(r'[0-9]+\.[0-9]+', tape)]
    # the far end may snap to a wall or a guide line, so check the parts add up rather than exact values
    check('Tape measure: a slanted drag shows across and down', len(nums) == 3 and abs((nums[1] ** 2 + nums[2] ** 2) ** 0.5 - nums[0]) < 0.011 and nums[2] > 0.5, repr(tape))
    pg.keyboard.press('Escape')
    check('Tape measure: Esc clears it', not pg.evaluate('!!document.querySelector(".overlay .tape")'))

    # ---------------- doors and windows: gaps, centring ----------------
    pg.evaluate('window.ramani.goStep(5)'); pg.wait_for_timeout(400)
    pg.keyboard.press('d')
    pg.mouse.move(*scr(pg, 560, 620)); pg.mouse.move(*scr(pg, 575, 620)); pg.wait_for_timeout(150)
    gaps = pg.evaluate('document.querySelectorAll(".overlay .gap-line").length')
    check('Door tool: the ghost shows the gaps either side', gaps >= 1, f'{gaps} gap lines')
    pg.keyboard.press('v')
    # an opening with room to move: pick one that is not already centred
    info = proj(pg, '''(() => { for (const w of p.walls) for (const o of w.openings) { const L = Math.hypot(w.b.x-w.a.x, w.b.y-w.a.y);
        if (L - o.w > 0.8) return { w: w.id, o: o.id, x: w.a.x + (w.b.x-w.a.x)/L*o.at, y: w.a.y + (w.b.y-w.a.y)/L*o.at } } return null })()''')
    pg.mouse.click(*scr_m(pg, info['x'], info['y'])); pg.wait_for_timeout(250)
    labels = pg.evaluate('[...document.querySelectorAll("#inspect label")].map(l => l.firstChild.textContent)')
    check('Inspector: an opening shows its gap either side', any(l.startswith('Gap ') for l in labels), str([l for l in labels if l.startswith('Gap')]))
    gap_inputs = pg.locator('#inspect label:has-text("Gap") input')
    if gap_inputs.count() == 2:
        gap_inputs.nth(0).fill('0.30'); gap_inputs.nth(0).dispatch_event('change'); pg.wait_for_timeout(200)
        g = [float(gap_inputs.nth(i).input_value()) for i in range(2)]
        check('Inspector: typing a gap moves the opening', abs(g[0] - 0.3) < 0.006, str(g))
        pg.click('#inspect button:has-text("Centre in its gap")'); pg.wait_for_timeout(200)
        g = [float(gap_inputs.nth(i).input_value()) for i in range(2)]
        check('Inspector: “Centre in its gap” evens the gaps', abs(g[0] - g[1]) < 0.011, str(g))
    else:
        check('Inspector: typing a gap moves the opening', False, f'{gap_inputs.count()} gap inputs')
    o_at = proj(pg, f'p.walls.find(w => w.id === "{info["w"]}").openings.find(o => o.id === "{info["o"]}").at')
    pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(600)
    o_at2 = proj(pg, f'p.walls.find(w => w.id === "{info["w"]}").openings.find(o => o.id === "{info["o"]}").at')
    check('Nudge: arrows slide a door or window along its wall', abs(abs(o_at2 - o_at) - 0.05) < 1e-6, f'{o_at:.3f} → {o_at2:.3f}')

    # ---------------- dimension tool, wall build-ups
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(400)
    pg.keyboard.press('k')
    n_d = proj(pg, '(p.dims || []).length')
    d0 = scr(pg, 110, 700); d1 = scr(pg, 310, 700); d2 = scr(pg, 310, 730)
    pg.mouse.click(*d0); pg.mouse.move(*d1, steps=4); pg.mouse.click(*d1); pg.mouse.move(*d2, steps=4); pg.mouse.click(*d2); pg.wait_for_timeout(300)
    dl = proj(pg, '(p.dims || [])[(p.dims || []).length - 1]')
    L = ((dl['b']['x'] - dl['a']['x']) ** 2 + (dl['b']['y'] - dl['a']['y']) ** 2) ** 0.5 if dl else 0
    check('Dimension tool: three clicks place a dimension', proj(pg, '(p.dims || []).length') == n_d + 1 and 3.5 < L < 4.3 and abs(dl['off']) > 0.3, f'{L:.2f} m, off {dl["off"] if dl else 0:.2f}')
    txt = pg.evaluate('[...document.querySelectorAll(".overlay .dimln:not(.draft) text")].map(t => t.textContent)')
    check('Dimension tool: shows its length in mm on the plan', str(round(L * 1000)) in txt, str(txt))
    check('Dimension tool: the new dimension is selected', pg.evaluate('window.ramani.editor.sel?.kind') == 'dim')
    pg.keyboard.press('Delete'); pg.wait_for_timeout(300)
    check('Dimension tool: Delete removes it', proj(pg, '(p.dims || []).length') == n_d)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(300)
    check('Dimension tool: undo brings it back', proj(pg, '(p.dims || []).length') == n_d + 1)
    pg.keyboard.press('v')
    wid = proj(pg, 'p.walls[0].id')
    pg.evaluate(f'window.ramani.editor.select({{ kind: "wall", id: "{wid}" }})'); pg.wait_for_timeout(300)
    pg.select_option('#inspect label:has-text("Build-up") select', 'brick230'); pg.wait_for_timeout(300)
    w0 = proj(pg, f'p.walls.find(w => w.id === "{wid}")')
    check('Build-up: choosing burnt brick sets the wall to 260 mm', w0.get('kind') == 'brick230' and abs(w0['t'] - 0.26) < 1e-6, f"{w0.get('kind')} {w0['t']}")
    bu = pg.inner_text('#inspect .buildup')
    check('Build-up: its layers are listed', 'burnt clay brick' in bu and 'plaster' in bu, bu)

    check('No page errors', not errs, '; '.join(errs[:3]))
    browser.close()

ok = sum(1 for r in results if r[1])
print(f'\n{ok}/{len(results)} passed')
sys.exit(0 if ok == len(results) else 1)
