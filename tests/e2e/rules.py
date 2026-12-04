"""
Ramani 3D site, rule checks and the permit set (Playwright for Python, headless Chromium).

  npm run build && npx vite preview --port 4173 &
  python tests/e2e/rules.py

Opens Site & rules from the floor bar, enters a plot, checks the results and the flags on
the plan, fixes a breach, then downloads the permit set from Drawings and reads it with
poppler. Exit code 1 if any check fails.
"""
import os, re, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

def fill(pg, name, value):
    sel = f'#rulesDlg [name="{name}"]'
    pg.fill(sel, value); pg.press(sel, 'Tab'); pg.wait_for_timeout(250)

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    ctx.route('**/api/health', lambda r: r.fulfill(json={'ok': True, 'ai': False}))
    ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.wait_for_timeout(800)
    pg.click('#demo')
    pg.wait_for_selector('.loader', state='attached', timeout=30000)
    pg.wait_for_selector('.loader', state='detached', timeout=150000)
    pg.evaluate('window.ramani.goStep(6)'); pg.wait_for_timeout(500)

    pg.click('#rulesBtn'); pg.wait_for_selector('#rulesDlg', timeout=10000); pg.wait_for_timeout(400)
    tally = pg.inner_text('#rulesDlg .rules-tally')
    check('Rules: the panel opens with a tally', 'pass' in tally, tally)
    check('Rules: the plot is assumed until entered', 'assumed' in pg.inner_text('#rulesDlg .rules-res'))
    check('Rules: room height under 3.0 m is flagged (GN 80 reg. 75)', pg.locator('#rulesDlg li.rs-fail[data-rule^="height-"]').count() == 1)
    check('Rules: the bathroom without a window is flagged (reg. 78)', pg.locator('#rulesDlg li.rs-fail[data-rule^="wc-"]').count() == 1)

    # enter a plot that's too narrow on the right
    fill(pg, 'width', '17'); fill(pg, 'depth', '22'); fill(pg, 'offsetSide', '2'); fill(pg, 'offsetFront', '6')
    check('Site: saved with the project, marked as entered', pg.evaluate('window.ramani.project.site.entered') is True and pg.evaluate('window.ramani.project.site.width') == 17)
    check('Rules: the right setback now fails', pg.locator('#rulesDlg li.rs-fail[data-rule="setback-right"]').count() == 1, pg.inner_text('#rulesDlg li[data-rule="setback-right"] b'))
    fill(pg, 'plotNo', '214'); fill(pg, 'block', 'C'); fill(pg, 'area', 'Mbweni')
    pg.fill('#rulesDlg [name="council"]', 'Kinondoni Municipal Council'); pg.press('#rulesDlg [name="council"]', 'Tab'); pg.wait_for_timeout(250)
    check('Rules: no "plot not entered" note once the plot and council are in', pg.locator('#rulesDlg li[data-rule="details"]').count() == 0)

    pg.click('#rulesDlg button:has-text("Done")'); pg.wait_for_timeout(500)
    check('Plan: the plot and building lines are drawn', pg.locator('.overlay .fl-plot').count() == 1 and pg.locator('.overlay .fl-line').count() == 1)
    check('Plan: the boundary that is too close is red', pg.locator('.overlay .fl-bad').count() >= 1)
    check('Plan: the failing bathroom is hatched with what is wrong', pg.locator('.overlay .fl-room').count() >= 1 and 'no window' in pg.text_content('.overlay .flags'))
    badge = pg.inner_text('#rulesBtn .fb-badge')
    check('Floor bar: a badge with the number to fix', badge.isdigit() and int(badge) >= 2, badge)

    # fix the setback: a wider plot
    pg.click('#rulesBtn'); pg.wait_for_selector('#rulesDlg', timeout=5000)
    fill(pg, 'width', '20')
    check('Rules: a wider plot passes the right setback', pg.locator('#rulesDlg li.rs-pass[data-rule="setback-right"]').count() == 1)
    # undo comes back through the panel
    pg.click('#rulesDlg h2'); pg.keyboard.press('Control+z'); pg.wait_for_timeout(400)
    check('Undo takes the plot width back', pg.evaluate('window.ramani.project.site.width') == 17)
    pg.click('#rulesDlg button:has-text("Done")'); pg.wait_for_timeout(300)

    # the permit set
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1500)
    pg.click('#drawings'); pg.wait_for_selector('#drawDlg:not([hidden])', timeout=5000)
    pg.select_option('#drawForm select[name="paper"]', 'A2')
    pg.check('#drawForm input[name="permit"]'); pg.wait_for_timeout(400)
    check('Drawings: the permit set is described', 'site plan at 1:200' in pg.inner_text('#drawFit'), pg.inner_text('#drawFit'))
    with pg.expect_download(timeout=60000) as d: pg.click('#drawPdf')
    path = os.path.join(tempfile.gettempdir(), 'ramani-permit.pdf'); d.value.save_as(path)
    info = subprocess.run(['pdfinfo', path], capture_output=True, text=True).stdout
    text = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True).stdout
    check('Permit PDF: cover, location and site plans, then the plans and sections', all(s in text for s in ['APPLICATION FOR A BUILDING PERMIT', 'LOCATION PLAN', 'SITE PLAN', 'GROUND FLOOR PLAN', 'SECTION A–A', 'A-001', 'A-002', 'A-003']), re.findall(r'Pages:\s+\d+', info)[0] if 'Pages' in info else '')
    check('Permit PDF: the council, plot and rule checks on it', 'Kinondoni Municipal Council' in text and 'Plot No. 214, Block C, Mbweni' in text and 'NOT MET' in text and 'GN 93' in text)
    check('Permit PDF: the site plan at 1:200', '1:200' in text)
    pg.keyboard.press('Escape')

    check('No page errors', not errs, '; '.join(errs[:3]))
    browser.close()

ok = sum(1 for r in results if r[1])
print(f'\n{ok}/{len(results)} passed')
sys.exit(0 if ok == len(results) else 1)
