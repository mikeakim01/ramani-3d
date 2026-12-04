"""
Ramani 3D cost estimate (Playwright for Python, headless Chromium).

  npm run build && npx vite preview --port 4173 &
  python tests/e2e/cost.py

Opens the Cost panel on the demo house, checks the bill, changes a price and a rate
(saved, undoable), the settings (VAT), the materials, and downloads the CSV (read back)
and the PDF (read with poppler). Exit code 1 if any check fails.
"""
import csv, io, os, re, subprocess, sys, tempfile
import openpyxl
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

def total(pg):
    return int(re.sub(r'[^0-9]', '', pg.inner_text('.boq-fig.big b')))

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
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1500)

    pg.click('#cost'); pg.wait_for_selector('#boqDlg', timeout=10000); pg.wait_for_timeout(300)
    check('Cost: the panel opens from the 3D view', pg.is_visible('#boqDlg .boq-table'))
    t0 = total(pg)
    check('Cost: a total in shillings', t0 > 10_000_000, f'TZS {t0:,}')
    secs = pg.eval_on_selector_all('#boqDlg tr.sec td:nth-child(2)', 'e => e.map(x => x.textContent)')
    check('Bill: sections from substructure to services', secs[:1] == ['Substructure'] and 'Walling' in secs and 'Finishes' in secs and 'Services (allowances)' in secs, str(secs))
    codes = pg.eval_on_selector_all('#boqDlg tr[data-code]', 'e => e.map(x => x.dataset.code)')
    check('Bill: walling, roofing-free (no roof yet), doors and windows, floor tiles', 'F6' in codes and any(c.startswith('E') for c in codes) and not any(c.startswith('D') for c in codes), ' '.join(codes))

    # a price: cement
    pg.click('.boq-tabs button[data-tab="prices"]'); pg.wait_for_timeout(200)
    pg.fill('#boqDlg tr[data-price="cement"] input', '25000'); pg.press('#boqDlg tr[data-price="cement"] input', 'Enter'); pg.wait_for_timeout(300)
    t1 = total(pg)
    check('Prices: dearer cement raises the total', t1 > t0, f'{t0:,} → {t1:,}')
    check('Prices: saved with the project', pg.evaluate('window.ramani.project.boq.prices.cement') == 25000)
    check('Prices: marked as changed, with a way back', pg.locator('#boqDlg tr[data-price="cement"].own .boq-reset').count() == 1)

    # a rate: floor tiles
    pg.click('.boq-tabs button[data-tab="bill"]'); pg.wait_for_timeout(200)
    qty = float(pg.inner_text('#boqDlg tr[data-code="F6"] td:nth-child(4)'))
    pg.fill('#boqDlg tr[data-code="F6"] input', '60000'); pg.press('#boqDlg tr[data-code="F6"] input', 'Enter'); pg.wait_for_timeout(300)
    amt = int(re.sub(r'[^0-9]', '', pg.inner_text('#boqDlg tr[data-code="F6"] td:nth-child(6)')))
    check('Bill: an item’s own rate gives qty × rate', abs(amt - round(qty * 60000)) <= 1, f'{qty} × 60,000 = {amt:,}')

    # undo from the panel's world: Ctrl+Z outside the inputs
    pg.click('#boqDlg h2')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(400)
    still = pg.evaluate('(window.ramani.project.boq.rates || {}).F6')
    check('Undo takes the rate back', still is None, str(still))

    # VAT
    pg.click('.boq-tabs button[data-tab="settings"]'); pg.wait_for_timeout(200)
    before = total(pg)
    pg.check('#boqDlg input[name="vat"]'); pg.wait_for_timeout(300)
    after = total(pg)
    check('Settings: VAT adds 18%', abs(after - before * 1.18) < 2, f'{before:,} → {after:,}')
    pg.uncheck('#boqDlg input[name="vat"]'); pg.wait_for_timeout(200)

    pg.click('.boq-tabs button[data-tab="materials"]'); pg.wait_for_timeout(200)
    mats = pg.inner_text('#boqDlg .boq-table')
    check('Materials: cement bags, blocks, tipper loads, labour days', 'Cement, 50 kg bag' in mats and 'Sandcrete block' in mats and 'tipper loads' in mats and 'days' in mats)

    # downloads
    with pg.expect_download(timeout=30000) as d: pg.click('#boqCsv')
    path = os.path.join(tempfile.gettempdir(), 'ramani-boq.csv'); d.value.save_as(path)
    rows = list(csv.reader(io.StringIO(open(path, encoding='utf-8-sig').read())))
    tot = next((r for r in rows if len(r) > 5 and r[1] == 'TOTAL'), None)
    check('CSV: opens as a table with the same total', d.value.suggested_filename.endswith('-bill-of-quantities.csv') and tot and int(tot[5]) == total(pg), str(tot))
    with pg.expect_download(timeout=30000) as d: pg.click('#boqPdf')
    path = os.path.join(tempfile.gettempdir(), 'ramani-boq.pdf'); d.value.save_as(path)
    text = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True).stdout
    check('PDF: bill, collection and price list', all(s in text for s in ['BILL OF QUANTITIES', 'COLLECTION', 'PRICE LIST USED', 'SUBSTRUCTURE', 'Carried forward' if 'Carried forward' in text else 'TOTAL']) and f'{total(pg):,}' in text, '')

    # ---------------- how sure, quotes, price sheets, the price book
    check('Sureness: a likely range around the total', 'likely between' in pg.inner_text('#boqDlg .boq-sum').lower() and 'estimates' in pg.inner_text('#boqSure'))
    pg.click('.boq-tabs button[data-tab="quotes"]'); pg.wait_for_timeout(300)
    req = pg.input_value('#quoteText')
    check('Quotes: a numbered request in Swahili and English for the hardware shop', req.startswith('Habari') and '1. Saruji' in req and 'Please reply' in req, req.splitlines()[3] if len(req.splitlines()) > 3 else req)
    href = pg.get_attribute('#quoteWa', 'href')
    check('Quotes: a WhatsApp link with the request', href.startswith('https://wa.me/?text=Habari'))
    pg.click('.boq-chips button[data-shop="blocks"]'); pg.wait_for_timeout(200)
    check('Quotes: the block yard gets only blocks', 'Tofali' in pg.input_value('#quoteText') and 'Saruji' not in pg.input_value('#quoteText'))
    pg.click('.boq-chips button[data-shop="hardware"]'); pg.wait_for_timeout(200)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    pg.click('#quoteCopy'); pg.wait_for_timeout(300)
    lines = pg.evaluate('window.ramani.project.boq.request.lines')
    check('Quotes: the request is kept with the project', len(lines) >= 3 and lines[0]['k'] == 'cement')
    nbar = next(i for i, l in enumerate(lines) if l['k'] == 'rebar') + 1
    pg.fill('#boqDlg input[name="supplier"]', 'Kariakoo Hardware')
    pg.fill('#boqDlg textarea[name="reply"]', f'Habari, bei:\n1. 18,800\n{nbar}. Y12 26,000 kwa nondo\nAsante')
    pg.click('#replyRead'); pg.wait_for_timeout(300)
    rows = pg.locator('#quoteReview tbody tr, #quoteReview table > tr').count()
    check('Quotes: the reply is read by its numbers', rows == 2, str(rows))
    before = pg.evaluate('window.ramani.project.boq.prices.cement')
    pg.click('#quoteApply'); pg.wait_for_timeout(400)
    pr = pg.evaluate('window.ramani.project.boq')
    check('Quotes: prices used, with supplier and date', pr['prices']['cement'] == 18800 and pr['priceInfo']['cement']['source'] == 'Kariakoo Hardware' and pr['priceInfo']['cement']['kind'] == 'quote', str(before))
    check('Quotes: a 12 m Y12 bar becomes a price per kilo', pr['prices']['rebar'] == round(26000 / 10.66), str(pr['prices']['rebar']))
    check('Sureness: part of the cost now priced from quotes', not re.search(r'Quotes and price sheets 0%', pg.inner_text('#boqSure')), pg.inner_text('#boqSure')[:80])
    book = pg.evaluate("JSON.parse(localStorage.getItem('ramani.priceBook.v1') || '{}')")
    check('Price book: the quote went into it', book.get('cement', {}).get('rate') == 18800)

    # a price sheet in Excel
    xl = os.path.join(tempfile.gettempdir(), 'ramani-prices.xlsx')
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(['ORODHA YA BEI - ABC Tiles']); ws.append([])
    ws.append(['Na.', 'Bidhaa', 'Kipimo', 'Bei (TSh)'])
    ws.append([1, 'Vigae vya sakafu 60x60', 'm2', 31000]); ws.append([2, 'Wall tiles 30x60', 'm2', 27500]); ws.append([3, 'Gundi ya vigae', 'mfuko', 22000]); ws.append([4, 'Delivery', 'trip', 50000])
    wb.save(xl)
    pg.fill('#boqDlg input[name="sheetSupplier"]', 'ABC Tiles')
    pg.set_input_files('#priceFile', xl); pg.wait_for_timeout(1200)
    sel = pg.eval_on_selector_all('#quoteReview select', 'e => e.map(x => x.value)')
    check('Price sheet (Excel): rows matched in Swahili and English', sel[:2] == ['floorTile', 'wallTile'] and sel[3] == '', str(sel))
    pg.click('#quoteApply'); pg.wait_for_timeout(400)
    info = pg.evaluate('window.ramani.project.boq.priceInfo.floorTile')
    check('Price sheet: prices used as from a price sheet', info['kind'] == 'import' and info['source'] == 'ABC Tiles' and pg.evaluate('window.ramani.project.boq.prices.floorTile') == 31000)

    # the price list shows where each came from
    pg.click('.boq-tabs button[data-tab="prices"]'); pg.wait_for_timeout(300)
    check('Prices: source and date shown', 'Quote: Kariakoo Hardware' in pg.inner_text('#boqDlg tr[data-price="cement"]') and '±' in pg.inner_text('#boqDlg .boq-prices thead'))

    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('Esc closes the panel', pg.locator('#boqDlg').count() == 0)

    # a new project starts from the price book
    pg.evaluate('window.ramani.project.boq = undefined')
    pg.click('#cost'); pg.wait_for_selector('#boqDlg', timeout=10000); pg.wait_for_timeout(300)
    b2 = pg.evaluate('window.ramani.project.boq')
    check('Price book: a project without prices starts from it', b2 and b2['prices'].get('cement') == 18800 and b2['prices'].get('floorTile') == 31000 and 'price book' in pg.inner_text('#boqSure'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('No page errors', not errs, '; '.join(errs[:3]))
    browser.close()

ok = sum(1 for r in results if r[1])
print(f'\n{ok}/{len(results)} passed')
sys.exit(0 if ok == len(results) else 1)
