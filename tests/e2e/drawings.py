"""
Drawings: PDF sheets and DXF from the 3D view's Drawings button, against the production build.

    npm run build && npx vite preview --port 4173 &
    python tests/e2e/drawings.py

Needs poppler (pdfinfo, pdftotext) and ezdxf (pip install ezdxf).
"""
import json, os, re, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

BASE = os.environ.get('RAMANI_URL', 'http://localhost:4173/')
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FIX = os.path.join(ROOT, 'tests', 'fixtures')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail else ''}", flush=True)

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    ctx.route('**/api/health', lambda r: r.fulfill(json={'ok': True, 'ai': False}))
    ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.wait_for_timeout(800)
    pg.set_input_files('#openJson', os.path.join(FIX, 'demo-project-v2.ramani.json')); pg.wait_for_timeout(900)
    pg.evaluate('window.ramani.goStep(8)'); pg.wait_for_timeout(1200)

    pg.click('#drawings'); pg.wait_for_selector('#drawDlg:not([hidden])', timeout=5000)
    check('Dialog: the Drawings button opens it', pg.is_visible('#drawForm'))
    pg.wait_for_function('() => document.getElementById("drawFit").textContent.length > 0', timeout=10000)
    fit = pg.inner_text('#drawFit')
    check('Dialog: says the scale the plan will print at', 'A3' in fit and '1:100' in fit, fit)
    pg.select_option('#drawForm select[name="paper"]', 'A4')
    try: pg.wait_for_function('() => document.getElementById("drawFit").textContent.includes("A4")', timeout=8000)
    except Exception: pass
    fit = pg.inner_text('#drawFit')
    check('Dialog: a smaller paper fits at a smaller scale', 'A4' in fit and '1:200' in fit, fit)
    pg.select_option('#drawForm select[name="paper"]', 'A3')
    pg.fill('#drawForm input[name="client"]', 'Mr & Mrs Mwakyusa')
    pg.fill('#drawForm input[name="location"]', 'Plot 214, Mbweni, Dar es Salaam')
    pg.fill('#drawForm input[name="drawnBy"]', 'M. Akim')

    with pg.expect_download(timeout=30000) as d: pg.click('#drawPdf')
    pdf = d.value
    path = os.path.join(tempfile.gettempdir(), 'ramani-drawings.pdf'); pdf.save_as(path)
    info = subprocess.run(['pdfinfo', path], capture_output=True, text=True).stdout
    text = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True).stdout
    check('PDF: downloads as <project>-drawings.pdf', pdf.suggested_filename.endswith('-drawings.pdf'), pdf.suggested_filename)
    check('PDF: A3 landscape pages: the plan, two of elevations, one of sections', re.search(r'Pages:\s+4\n', info) and '1190.55 x 841.89' in info, ' '.join(l for l in info.splitlines() if l.startswith(('Pages', 'Page size'))))
    check('PDF: elevations and sections, numbered A-201, A-301', all(s in text for s in ['SOUTH ELEVATION', 'NORTH ELEVATION', 'EAST ELEVATION', 'WEST ELEVATION', 'SECTION A–A', 'SECTION B–B', 'A-201', 'A-202', 'A-301', 'FFL GROUND FLOOR']), '')
    check('PDF: title block filled in', all(s in text for s in ['Mr & Mrs Mwakyusa', 'Plot 214, Mbweni', 'M. Akim', 'GROUND FLOOR PLAN', '1:100 @ A3', 'A-101']))
    check('PDF: dimensions in millimetres and room areas', '14240' in text and '10240' in text and 'LIVING ROOM' in text and 'm2' in text.replace('m 2', 'm2'))

    # plans only
    pg.uncheck('#drawForm input[name="elevations"]'); pg.uncheck('#drawForm input[name="sections"]')
    with pg.expect_download(timeout=30000) as d: pg.click('#drawPdf')
    p2 = os.path.join(tempfile.gettempdir(), 'ramani-plan-only.pdf'); d.value.save_as(p2)
    check('PDF: plans only when elevations and sections are unticked', re.search(r'Pages:\s+1\n', subprocess.run(['pdfinfo', p2], capture_output=True, text=True).stdout))
    pg.check('#drawForm input[name="elevations"]'); pg.check('#drawForm input[name="sections"]')

    with pg.expect_download(timeout=30000) as d: pg.click('#drawDxf')
    dxf = d.value
    dpath = os.path.join(tempfile.gettempdir(), 'ramani-plans.dxf'); dxf.save_as(dpath)
    audit = subprocess.run([sys.executable, '-c', f'''
import ezdxf, json
from ezdxf import recover
doc, a = recover.readfile({dpath!r})
msp = doc.modelspace()
xs = [v.dxf.location.x for e in msp.query('POLYLINE[layer=="A-WALL"]') for v in e.vertices]
ys = [v.dxf.location.y for e in msp.query('POLYLINE[layer=="A-WALL"]') for v in e.vertices]
print(json.dumps({{"v": doc.dxfversion, "errors": len(a.errors), "layers": sorted(l.dxf.name for l in doc.layers), "w": max(xs) - min(xs), "h": max(ys) - min(ys),
  "arcs": len(msp.query("ARC")), "texts": [t.dxf.text for t in msp.query("TEXT[layer=='A-AREA-IDEN']")][:4]}}))
'''], capture_output=True, text=True)
    a = json.loads(audit.stdout or '{}') if audit.returncode == 0 else {}
    check('DXF: opens in a CAD reader with no errors', a.get('v') == 'AC1009' and a.get('errors') == 0, audit.stderr[-200:] if audit.returncode else '')
    check('DXF: standard layers, elevations and sections on their own', all(l in a.get('layers', []) for l in ['A-WALL', 'A-DOOR', 'A-GLAZ', 'A-AREA-IDEN', 'A-ANNO-DIMS', 'A-ELEV-OTLN', 'A-SECT-MCUT', 'A-SECT-BYND']), str(a.get('layers')))
    check('DXF: full size in millimetres (14240 × 10240)', abs(a.get('w', 0) - 14240) < 1 and abs(a.get('h', 0) - 10240) < 1, f"{a.get('w', 0):.0f} × {a.get('h', 0):.0f}")
    check('DXF: door swings and room names', a.get('arcs', 0) >= 6 and 'LIVING ROOM' in a.get('texts', []), str(a.get('texts')))

    # the details are remembered with the project
    pg.click('#drawClose'); pg.wait_for_timeout(200)
    check('Dialog: Close hides it', not pg.is_visible('#drawForm'))
    sheet = pg.evaluate('window.ramani.project.sheet')
    check('Project: remembers the title block details', sheet and sheet.get('client') == 'Mr & Mrs Mwakyusa' and sheet.get('drawnBy') == 'M. Akim', json.dumps(sheet))
    pg.click('#drawings'); pg.wait_for_timeout(500)
    check('Dialog: opens again with them filled in', pg.input_value('#drawForm input[name="location"]') == 'Plot 214, Mbweni, Dar es Salaam')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('Dialog: Esc closes it', not pg.is_visible('#drawForm'))
    pg.click('#drawings'); pg.wait_for_timeout(500)
    with pg.expect_download(timeout=30000) as d: pg.click('#drawIfc')
    ifc = d.value
    ipath = os.path.join(tempfile.gettempdir(), 'ramani-model.ifc'); ifc.save_as(ipath)
    v = subprocess.run([sys.executable, '-c', f'''
import ifcopenshell, ifcopenshell.validate, json
f = ifcopenshell.open({ipath!r}); log = ifcopenshell.validate.json_logger(); ifcopenshell.validate.validate(f, log)
print(json.dumps({{"schema": f.schema, "issues": len(log.statements), "walls": len(f.by_type("IfcWall")), "doors": len(f.by_type("IfcDoor")), "windows": len(f.by_type("IfcWindow")), "spaces": [s.Name for s in f.by_type("IfcSpace")]}}))
'''], capture_output=True, text=True)
    r = json.loads(v.stdout or '{}') if v.returncode == 0 else {}
    check('IFC: downloads as <project>.ifc', ifc.suggested_filename.endswith('.ifc'), ifc.suggested_filename)
    check('IFC: valid IFC4 (IfcOpenShell finds no schema issues)', r.get('schema') == 'IFC4' and r.get('issues') == 0, v.stderr[-200:] if v.returncode else f"{r.get('issues')} issues")
    check('IFC: walls, doors, windows and named rooms', r.get('walls') == 14 and r.get('doors', 0) + r.get('windows', 0) == 19 and 'Living room' in r.get('spaces', []), json.dumps(r)[:200])
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)

    # a roof: pitch and eaves in the 3D view, then a roof plan sheet
    pg.select_option('#roof', 'hip'); pg.wait_for_timeout(600)
    check('Roof: pitch and eaves controls show for a sloping roof', pg.is_visible('#pitchWrap') and pg.is_visible('#ohWrap'))
    pg.select_option('#roofPitch', '30'); pg.select_option('#roofOh', '0.6'); pg.wait_for_timeout(600)
    r = pg.evaluate('window.ramani.project.roof')
    check('Roof: pitch and eaves saved with the project', r.get('style') == 'hip' and r.get('pitch') == 30 and abs(r.get('overhang', 0) - 0.6) < 1e-9, json.dumps(r))
    pg.click('#drawings'); pg.wait_for_timeout(500)
    with pg.expect_download(timeout=30000) as d: pg.click('#drawPdf')
    p3 = os.path.join(tempfile.gettempdir(), 'ramani-roof.pdf'); d.value.save_as(p3)
    info3 = subprocess.run(['pdfinfo', p3], capture_output=True, text=True).stdout
    text3 = subprocess.run(['pdftotext', '-layout', p3, '-'], capture_output=True, text=True).stdout
    check('PDF: a roof plan sheet with the pitch and eaves', re.search(r'Pages:\s+5\n', info3) and 'ROOF PLAN' in text3 and 'PITCH 30°' in text3 and 'OVERHANG 600 MM' in text3 and 'RIDGE' in text3, text3[:0])
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)

    check('No page errors', not errs, '; '.join(errs[:3]))
    browser.close()

ok = sum(1 for r in results if r[1])
print(f'\n{ok}/{len(results)} passed')
sys.exit(0 if ok == len(results) else 1)
