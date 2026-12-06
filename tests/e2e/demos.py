"""
Ramani 3D demo buildings, finishes, voids and the cutaway (Playwright for Python, headless Chromium).

  npm run build && npx vite preview --port 4173 &
  python tests/e2e/demos.py

Opens each of the five demo buildings from the start screen, checks its floors, finish and the
cutaway that plays on opening; switches finishes; opens the plan steps of a demo; draws a void
and sets a stair railing; runs the phone layout of the gallery. Exit code 1 if any check fails.
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

EXPECT = {'villa': (2, 'gallery'), 'flats': (4, 'warm'), 'mansion': (2, 'dark'), 'townhouse': (3, 'white'), 'bungalow': (2, 'warm')}

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    ctx.route('**/api/health', lambda r: r.fulfill(json={'ok': True, 'ai': False}))
    ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.wait_for_timeout(800)

    cards = pg.locator('.demo-card')
    check('Start: five demo buildings', cards.count() == 5, str(cards.count()))
    check('Start: each card says its floors and area', all('floors' in cards.nth(i).inner_text() and 'm²' in cards.nth(i).inner_text() for i in range(cards.count())))

    for did, (floors, fin) in EXPECT.items():
        pg.goto(BASE); pg.wait_for_timeout(500)
        pg.click(f'[data-demo={did}]'); pg.wait_for_timeout(1200)
        n = pg.evaluate('window.ramani.project.levels.length')
        shown = pg.evaluate('getComputedStyle(document.querySelector("#studio")).display') != 'none' and pg.locator('#model canvas').count() == 1
        check(f'{did}: opens in 3D with {floors} floors', shown and n == floors, f'{n} floors')
        check(f'{did}: finish {fin}', pg.input_value('#finish') == fin, pg.input_value('#finish'))
        check(f'{did}: the floor picker lists every floor', pg.locator('#floorShow option').count() == floors + 1)
        pg.wait_for_timeout(3200)
        cut = pg.evaluate('window.ramani.viewer.cutT')
        check(f'{did}: cuts open after opening', pg.is_checked('#tCut') and cut == 1, f'cutT {cut}')
        meshes = pg.evaluate('(() => { let n = 0; window.ramani.viewer.model.traverse((o) => { if (o.isMesh) n++ }); return n })()')
        check(f'{did}: model built', meshes > 50, f'{meshes} meshes')

    # the mansion: a void with a railing, glass stair rails, open treads
    pg.goto(BASE); pg.wait_for_timeout(500)
    pg.click('[data-demo=mansion]'); pg.wait_for_timeout(1500)
    lv = pg.evaluate('window.ramani.project.levels[1]')
    check('Mansion: the first floor has a void over the great room', len(lv.get('voids', [])) == 1 and lv['voids'][0]['w'] == 9)
    st = pg.evaluate('window.ramani.project.levels[0].stairs[0]')
    check('Mansion: open-tread stair with a glass balustrade', st.get('open') is True and st.get('rail') == 'glass')

    # cutaway: closes and opens again
    pg.click('#tCut + span'); pg.wait_for_timeout(2600)
    check('Cutaway: unticking closes the building', pg.evaluate('window.ramani.viewer.cutT') == 0)
    pg.click('#tCut + span'); pg.wait_for_timeout(2600)
    check('Cutaway: ticking opens it again', pg.evaluate('window.ramani.viewer.cutT') == 1)
    pg.click('#walk'); pg.wait_for_timeout(500)
    check('Cutaway: walking in closes it', not pg.is_checked('#tCut') and pg.evaluate('window.ramani.viewer.cutT') == 0)
    pg.click('#orbit'); pg.wait_for_timeout(300)

    # finishes: whole house, undo, then per room
    pg.select_option('#finish', 'classic'); pg.wait_for_timeout(800)
    check('Finish: Classic clears the house finish', pg.evaluate('window.ramani.project.finish') is None)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(800)
    check('Finish: undo brings Dark luxe back', pg.evaluate('window.ramani.project.finish') == 'dark' and pg.input_value('#finish') == 'dark')
    pg.evaluate('window.ramani.goStep(6)'); pg.wait_for_timeout(600)
    check('Plan steps open for a demo (no drawing)', pg.is_visible('#desk') and pg.locator('#stepBody .card').count() > 5)
    pg.locator('#stepBody .card .fin-sel').first.select_option('warm'); pg.wait_for_timeout(500)
    check('Rooms: a room can have its own finish', any(l.get('finish') == 'warm' for l in pg.evaluate('window.ramani.project.levels[0].labels')))

    # the Void tool on an upper floor, and its railing
    pg.evaluate('window.ramani.project.active = 1; window.ramani.commit("floor")'); pg.wait_for_timeout(500)
    before = len(pg.evaluate('window.ramani.level.voids') or [])
    pg.evaluate('window.ramani.editor.setTool ? 0 : 0')
    pg.keyboard.press('o'); pg.wait_for_timeout(200)
    box = pg.locator('#sheet').bounding_box()
    pg.mouse.move(box['x'] + box['width'] * 0.72, box['y'] + box['height'] * 0.62)
    pg.mouse.down(); pg.mouse.move(box['x'] + box['width'] * 0.8, box['y'] + box['height'] * 0.72, steps=6); pg.mouse.up(); pg.wait_for_timeout(500)
    after = pg.evaluate('window.ramani.level.voids') or []
    check('Void tool: a drag adds a void', len(after) == before + 1, f'{before} → {len(after)}')
    check('Void tool: the inspector offers its railing', pg.locator('#inspect select').count() >= 1 and 'void' in pg.inner_text('#inspect').lower())
    pg.keyboard.press('Delete'); pg.wait_for_timeout(300)
    check('Void tool: Delete removes it', len(pg.evaluate('window.ramani.level.voids') or []) == before)

    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2500)
    check('Back in 3D after editing', pg.locator('#model canvas').count() == 1)

    # house colours and materials
    pg.click('#palette'); pg.wait_for_selector('#palPanel', timeout=5000); pg.wait_for_timeout(300)
    check('Colours: the panel opens beside the model', pg.is_visible('#palPanel') and pg.locator('.pal-preset').count() == 7)
    pg.click('[data-preset=savanna]'); pg.wait_for_timeout(1500)
    pal = pg.evaluate('window.ramani.project.palette')
    check('Colours: a preset sets walls, feature, roof, frames and door', pal['preset'] == 'savanna' and pal['facade'] == 'textured' and pal['accent'] == 'stone' and pal['roofMat'] == 'clay')
    pg.click('.pal-chips[data-name=facade] [data-v=brick]'); pg.wait_for_timeout(1200)
    pal = pg.evaluate('window.ramani.project.palette')
    check('Colours: choosing face brick changes the facade and its colour', pal['facade'] == 'brick' and pal['walls'] == '#a4553a' and 'preset' not in pal)
    pg.click('.pal-swatches[data-name=frames] [data-hex="#f2f0ea"]'); pg.wait_for_timeout(1000)
    check('Colours: frame colour', pg.evaluate('window.ramani.project.palette.frames') == '#f2f0ea')
    pg.select_option('#palPanel select[data-zone=living]', 'marble'); pg.wait_for_timeout(1000)
    check('Colours: floors by kind of room', pg.evaluate('window.ramani.project.palette.floors.living') == 'marble')
    pg.wait_for_function('document.querySelector(".pal-est b")', timeout=10000)
    check('Colours: the estimate follows the materials', 'TZS' in pg.inner_text('.pal-est'), pg.inner_text('.pal-est'))
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(1000)
    check('Colours: undo works and the panel follows', pg.evaluate('(window.ramani.project.palette.floors || {}).living') is None and pg.input_value('#palPanel select[data-zone=living]') == '')
    pg.click('#palPanel .pal-head button'); pg.wait_for_timeout(300)
    check('Colours: Done closes the panel', pg.locator('#palPanel').count() == 0)
    pg.click('#cost'); pg.wait_for_selector('#boqDlg', timeout=10000); pg.wait_for_timeout(400)
    bill = pg.inner_text('#boqDlg')
    check('Cost: the bill has the brick, the stone feature and the clay tiles', 'Face brick slip cladding' in bill and 'Natural stone cladding' in bill and 'Clay roof tiles' in bill)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check('No page errors', not errs, '; '.join(errs[:3]))

    # phones: the gallery scrolls sideways inside the page, nothing else does
    m = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    m.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    mp = m.new_page(); mp.goto(BASE); mp.wait_for_timeout(800)
    check('Phone: no sideways scroll on the start screen', mp.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    check('Phone: demo cards scroll in their row', mp.evaluate('(() => { const r = document.querySelector("#demoRow"); return r.scrollWidth > r.clientWidth })()'))
    mp.locator('[data-demo=townhouse]').tap(); mp.wait_for_timeout(1500)
    check('Phone: a demo opens in 3D with the controls on screen', mp.evaluate('(() => { const e = document.querySelector("#tCut + span").getBoundingClientRect(); return e.bottom <= innerHeight && e.width > 0 })()'))
    check('Phone: six actions in the tab bar, all on screen', mp.evaluate('[...document.querySelectorAll(".hud-actions .hud-btn")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 })'))
    mp.locator('#dockMin').tap(); mp.wait_for_timeout(500)
    folded = mp.evaluate('(() => { const d = document.querySelector("#dock").getBoundingClientRect(); return { h: d.height, actions: getComputedStyle(document.querySelector(".hud-actions")).display, walk: document.querySelector("#walk").getBoundingClientRect().width } })()')
    check('Phone: the controls fold down to Orbit / Walk in', folded['actions'] == 'none' and folded['walk'] > 0 and folded['h'] < 140, str(folded))
    mp.reload(); mp.wait_for_timeout(800); mp.locator('[data-demo=townhouse]').tap(); mp.wait_for_timeout(1500)
    check('Phone: they stay folded next time', mp.evaluate('document.querySelector("#dock").classList.contains("min")'))
    mp.locator('#dockMin').tap(); mp.wait_for_timeout(500)
    check('Phone: and open again', mp.evaluate('!document.querySelector("#dock").classList.contains("min")') and mp.get_attribute('#dockMin', 'aria-expanded') == 'true')
    mp.locator('#palette').tap(); mp.wait_for_timeout(600)
    check('Phone: colours open as a sheet with Done on screen', mp.evaluate('(() => { const r = document.querySelector("#palPanel .pal-head button").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })()'))
    browser.close()

ok = sum(1 for r in results if r[1])
print(f'\n{ok}/{len(results)} passed')
sys.exit(0 if ok == len(results) else 1)
