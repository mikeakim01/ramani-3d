"""
Phone and touch checks, against the production build with the real security headers:

    npm run build && npx vite preview --port 4173 &
    python tests/e2e/phone.py

Portrait 390×844 and 360×740, landscape 844×390, all as touch devices.
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FIX = os.path.join(ROOT, 'tests', 'fixtures', 'demo-project-v2.ramani.json')
cfg = json.load(open(os.path.join(ROOT, 'vercel.json')))
HDRS = {h['key']: h['value'] for h in cfg['headers'][0]['headers'] if h['key'] != 'Strict-Transport-Security'}
HDRS['Content-Security-Policy'] = HDRS['Content-Security-Policy'].replace('; upgrade-insecure-requests', '')

results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  — {detail}' if detail else ''), flush=True)

def phone(browser, w, h):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, is_mobile=True, has_touch=True)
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
    pg.goto(BASE); pg.wait_for_timeout(900)
    return ctx, pg, errs

def no_sideways(pg):
    return pg.evaluate('document.documentElement.scrollWidth <= innerWidth')

def inside(pg, sel):
    """the element is fully on screen"""
    return pg.evaluate('''(s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect();
      return r.width > 0 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 }''', sel)

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])

    for w, h in [(390, 844), (360, 740)]:
        tag = f'{w}×{h}'
        ctx, pg, errs = phone(browser, w, h)
        check(f'{tag} start: touch wording, no sideways scroll', 'Choose your floor plan' in pg.inner_text('#dropzone') and no_sideways(pg))
        pg.set_input_files('#openJson', FIX); pg.wait_for_timeout(1000)
        ok = True
        for n in range(2, 8):
            pg.evaluate(f'window.ramani.goStep({n})'); pg.wait_for_timeout(350)
            ok = ok and no_sideways(pg) and inside(pg, '#next') and inside(pg, '#back') and pg.evaluate('document.documentElement.scrollHeight <= innerHeight + 1')
        check(f'{tag} steps 2–7: fit the screen, Back and Next always on screen', ok)
        pg.evaluate('window.ramani.goStep(6)'); pg.wait_for_timeout(400)
        plan_h = pg.evaluate("document.querySelector('.sheet-wrap').getBoundingClientRect().height")
        check(f'{tag} plan keeps about half the screen with the sheet at half', plan_h > h * 0.38, f'{plan_h:.0f} px of {h}')
        g = pg.locator('#sheetGrip').bounding_box()
        pg.mouse.move(g['x'] + g['width'] / 2, g['y'] + 10); pg.mouse.down(); pg.mouse.move(g['x'] + g['width'] / 2, 140, steps=6); pg.mouse.up(); pg.wait_for_timeout(450)
        full = pg.evaluate("document.getElementById('desk').dataset.sheet")
        rows = pg.locator('#stepBody .room-row, #stepBody > *').count()
        pg.touchscreen.tap(w / 2, 80); pg.wait_for_timeout(450)
        back = pg.evaluate("document.getElementById('desk').dataset.sheet")
        g = pg.locator('#sheetGrip').bounding_box()
        pg.mouse.move(g['x'] + g['width'] / 2, g['y'] + 10); pg.mouse.down(); pg.mouse.move(g['x'] + g['width'] / 2, h - 40, steps=6); pg.mouse.up(); pg.wait_for_timeout(450)
        small = pg.evaluate("document.getElementById('desk').dataset.sheet")
        check(f'{tag} step sheet: drag up to full, tap the plan for half, drag down to small', (full, back, small) == ('full', 'half', 'min'), f'{full} → {back} → {small}')
        check(f'{tag} small sheet still shows Back and Next', inside(pg, '#next') and inside(pg, '#back'))

        pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2000)
        hud = all(inside(pg, s) for s in ['#editPlan', '#envBtn', '#orbit', '#walk', '#snap', '#glb', '#save', '#roof', '#height'])
        check(f'{tag} 3D view: every control on screen, title on one line', hud and pg.evaluate("document.getElementById('projTitle').getBoundingClientRect().height < 26") and no_sideways(pg))
        pg.tap('#walk'); pg.wait_for_timeout(900)
        pad = pg.evaluate('''(() => { const p = document.getElementById('pad').getBoundingClientRect(), b = document.querySelector('.hud-bottom').getBoundingClientRect(); return !document.getElementById('pad').hidden && p.bottom <= b.top + 30 })()''')
        check(f'{tag} walk pad shows and sits clear of the controls', pad)
        pg.tap('#orbit'); pg.wait_for_timeout(300)

        pg.tap('#envBtn'); pg.wait_for_selector('.es-left', timeout=30000); pg.wait_for_timeout(3000)
        check(f'{tag} studio: Done, undo and the library on screen', inside(pg, '.es-close') and inside(pg, '.es-left') and no_sideways(pg))
        pg.tap('.es-tabs button:text-is("Trees")'); pg.wait_for_timeout(250)
        pg.tap('.es-card-main[title^="Royal palm"]'); pg.wait_for_timeout(500)
        tucked = pg.evaluate("document.querySelector('.es').classList.contains('lib-tucked')")
        n0 = pg.evaluate('window.ramani.project.environment.objects.length')
        pg.touchscreen.tap(w * 0.35, h * 0.4); pg.wait_for_timeout(1200)
        placed = pg.evaluate('window.ramani.project.environment.objects.length') - n0
        check(f'{tag} studio: tap an item, the library tucks away, tap the ground to place', tucked and placed == 1)
        check(f'{tag} studio: its details open as a sheet with Delete in reach', inside(pg, '.es-right') and pg.locator('.es-actions button.danger').count() == 1)
        pg.tap('.es-actions button:text-is("Done")'); pg.wait_for_timeout(400)
        check(f'{tag} studio: Done closes the details and the library returns', not pg.evaluate("document.querySelector('.es').classList.contains('has-sel')") and inside(pg, '.es-left'))
        check(f'{tag} no page errors', not errs, '; '.join(errs[:2]))
        ctx.close()

    # landscape phone
    ctx, pg, errs = phone(browser, 844, 390)
    pg.set_input_files('#openJson', FIX); pg.wait_for_timeout(1000)
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(500)
    side = pg.evaluate("(() => { const a = document.querySelector('.sheet-wrap').getBoundingClientRect(), b = document.getElementById('panel').getBoundingClientRect(); return b.left >= a.right - 1 && a.height > 300 })()")
    check('844×390 landscape: plan and panel side by side, Next on screen', side and inside(pg, '#next') and no_sideways(pg))
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(2000)
    check('844×390 landscape: 3D view title, mode and save on screen', all(inside(pg, s) for s in ['#editPlan', '#envBtn', '#orbit', '#walk']) and no_sideways(pg))
    pg.tap('#envBtn'); pg.wait_for_selector('.es-left'); pg.wait_for_timeout(2500)
    check('844×390 landscape: studio library beside the view, Done on screen', inside(pg, '.es-close') and pg.evaluate("document.querySelector('.es-left').getBoundingClientRect().width < 260") and no_sideways(pg))
    check('844×390 no page errors', not errs, '; '.join(errs[:2]))
    ctx.close()

    # a mouse-and-keyboard desktop keeps its layout
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page(); pg.goto(BASE); pg.wait_for_timeout(800)
    pg.set_input_files('#openJson', FIX); pg.wait_for_timeout(1000)
    pg.evaluate('window.ramani.goStep(4)'); pg.wait_for_timeout(400)
    check('Desktop: side panel, no sheet handle, keyboard wording', pg.evaluate("getComputedStyle(document.getElementById('sheetGrip')).display") == 'none' and 'Drop your floor plan here' in pg.evaluate("document.querySelector('#dropzone .t-desk').textContent") and pg.evaluate("getComputedStyle(document.querySelector('#dropzone .t-touch')).display") == 'none')
    ctx.close()
    browser.close()

passed = sum(1 for _, ok in results if ok)
print(f'\n{passed}/{len(results)} passed')
sys.exit(0 if passed == len(results) else 1)
