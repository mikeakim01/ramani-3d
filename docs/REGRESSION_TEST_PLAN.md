# Ramani 3D — Regression Test Plan

No phase is complete if this plan isn't green, apart from known failures listed with a reason.

## 1. Automated end-to-end run

`tests/e2e/regression.py` uses Playwright for Python with headless Chromium and software WebGL.

- **What it runs against:** the **production build**, served locally.
- **Security headers:** the real ones from `vercel.json` are applied to every response, so CSP problems fail the run.
- **Plans:** `/api/health` is stubbed. The fixtures in `tests/fixtures/` are the demo house as PDF, PNG and a scan-like JPG, all generated, so no client drawings are in the repo.

```bash
npm run build
npx vite preview --port 4173 &
pip install playwright && python -m playwright install chromium
python tests/e2e/regression.py
# optional: also a real plan, kept outside the repo
RAMANI_EXTRA_PDF=/path/to/plan.pdf python tests/e2e/regression.py
```

### Checks and the last result (1 December 2026, commit `31a61e6`): 32 of 33 pass

| # | Check | Result |
|---|---|---|
| 1 | Demo: build screen ≥ 20 s, then the 3D view | PASS (22.8 s) |
| 2 | Demo: walls, openings, rooms read | PASS (14 · 19 · 6) |
| 3 | 3D model has meshes | PASS |
| 4 | Walk mode on and back to orbit | PASS |
| 5 | Collision solids exist | PASS |
| 6 | Roof styles switch with no errors | PASS |
| 7 | 3D survives a lost graphics context (told, restored, model redrawn) | PASS |
| 8 | Snapshot is a valid PNG | PASS |
| 9 | GLB export: zip holds a valid `glTF` binary | PASS |
| 10 | Save: project JSON (`app`, `v: 3`, `levels[0].walls`) | PASS |
| 11 | Scale: measuring the 14 m line as 7 m halves the plan (metres model) | PASS |
| 12 | Scale: undo restores it | PASS |
| 13 | Walls: draw → undo → redo | PASS |
| 14 | Walls: trace adds a wall from the drawing | PASS |
| 15 | Openings: add a door and a window | PASS |
| 16 | Rooms: the name tool adds a label | PASS |
| 17 | Entrance: candidates offered | PASS |
| 18 | Demo journey: no page errors | PASS |
| 19 | Restore: the saved JSON reopens with the same walls | PASS |
| 20 | Restore: an old **v2** project file opens, converted to metres | PASS (14 walls · 6 rooms · 128 m²) |
| 21 | Autosave: edits survive a reload via "Continue your last plan" | PASS |
| 22 | Autosave: kept in IndexedDB; the old localStorage copy is removed | PASS |
| 23 | Autosave: an 8 MB drawing saves and resumes | PASS |
| 24 | Autosave: an old v2 localStorage autosave resumes, converted | PASS |
| 25 | Autosave refused (IndexedDB unavailable): a notice stays on screen and "Save a copy" downloads a v3 file | PASS |
| 26–27 | Upload PDF: content plus no errors | PASS |
| 28–29 | Upload PNG: content plus no errors | PASS |
| 30 | Upload scan-like JPG: content | **FAIL (known):** 64 walls and 0 labels; stray strokes read as walls (see F3 and F4 in the inventory, and `OUTSTANDING_ISSUES.md`) |
| 31 | Upload scan-like JPG: no errors | PASS |
| 32 | Phone: no sideways scrolling | PASS |
| 33 | Status page resolves | PASS |

### Environment Studio suite (`tests/e2e/environment.py`): 47 of 47 pass (3 December 2026)

Runs the same way (`python tests/e2e/environment.py` against `vite preview`). It covers the brief's testing list: adding, moving, rotating, animating and grounding a person; grass; trees; planting zones; terrain; neighbours and the three-house limit; saving, restoring and autosaving; the visibility toggle; GLB export; many assets (145 added in 48 ms with software GL; moving one rebuilds only it, 5.5 ms); and that the building's data and 3D geometry are unchanged. Since 3 December it also drags a planting zone's move and size handles, adds a bend to a path by dragging a yellow dot, removes a point with Delete, and checks the snap switch.

### Phone suite (`tests/e2e/phone.py`): 29 of 29 pass (2 December 2026)

Touch devices at 390×844, 360×740 and 844×390, plus a desktop guard. Covers no sideways scrolling, Back/Next always on screen, the step sheet's drag states (full → half → small), every 3D-view control on screen, the walk pad, the Environment Studio's library sheet, tap-to-place and details sheet, and the landscape layouts. Real-device checks (iPhone Safari, Android Chrome) are still manual.

### Drawings suite (`tests/e2e/drawings.py`): 16 of 16 pass (4 December 2026)

The Drawings button and dialog; the fit line (A3 1:100, A4 1:200 for the demo); the PDF checked with `pdfinfo` and `pdftotext` (one A3 landscape page, title block, 14240 × 10240 dimensions, room names and areas); the DXF audited with `ezdxf` (R12, no errors, standard layers, 14240 × 10240 mm walls, swings, room names); the details remembered and refilled; Close and Esc. Needs poppler and `pip install ezdxf`.

### Furniture suite (`tests/e2e/furniture.py`): 21 of 21 pass (4 December 2026)

Storage racks: the Storage tab and its five rendered thumbnails; placing a rack (placed square), the real model replacing the loading box at its true size (1.70 × 1.80 × 0.73 m) on the ground; a finish; the quarter-turn button; a rack inside the house on the floor, with that room's automatic furniture stepping aside; its footprint as a walk-mode solid. Interior: the tab with all 38 pieces and thumbnails, placing a sofa and moving it indoors, a leather finish, a sofa blocking walking while a rug doesn't. Then save, reopen and GLB export.

### Plan-tools suite (`tests/e2e/tools.py`): 19 of 19 pass (3 December 2026)

Typed wall lengths (3.5 + Enter gives an exact 3.50 m wall; the run continues; Enter alone ends it), the length-and-angle tag, arrow-key nudging of a wall (joined walls follow; one undo per burst) and of a door along its wall, the gap tags on the door ghost, the *Gap* fields and *Centre in its gap*, and the tape measure (two clicks, a slanted drag, Esc, no change to the scale).

**Reading reference, 3 December 2026:** the Mbweni villa sheets (made in this project, A3 at 1:100) — ground floor PDF: 30 walls, 22 doors, 17 windows, 19 of 19 room names, scale from the 33.00 × 22.00 m dimensions matching 13 written room areas; the same sheet as a PNG: 28 walls, 19 doors, 18 names; first floor PDF: 36 walls, 22 doors, 27 windows, 24 names, scale matching 20 room areas.

**Manual reference run, 2 December 2026:** the A-101 ground-floor CAD PDF (client drawing, not in the repo) gave 19 walls, 10 doors, 14 windows and 13 of 13 room names, with the scale read from the 14.00 m dimension. That's within 0.1% of the true scale.

## 2. Manual checks (not yet automated)

Run these before a release, or when touching the related code:

- **Upload:** drag-and-drop a file onto the start page.
- **Touch:** pinch-zoom and two-finger pan in the editor; the walk-mode touch pad.
- **Full screen** in the 3D view.
- **Walls:** a wall run (click, click, double-click); the Room tool; move a wall and check joined walls follow; split by double-click; 15° steps and Shift for free angles.
- **Doors:** X / Shift+X flip; drag-resize stops at neighbouring openings; door and window types in 3D.
- **Walk-through:** you can't pass through walls, and you can pass through doorways.
- **Dark and light themes.**
- **Production after deploy:** `/status` is green; `/ocr/worker.js` is served.

## 3. Unit tests (Vitest): 54, all passing

`npm run check` runs them with the type check and lint. Files in `src/__tests__/`:

| File | Covers |
|---|---|
| `labels.test.ts` | English and Swahili names → room types; mm dimension and room-size scale |
| `rooms.test.ts` | Rooms, areas and open-plan naming on the demo house, in pixels and in metres (same result) |
| `model.test.ts` | v2 → v3 conversion; `toPx`/`fromPx` round trip; `rescale`; file round trip; bad files rejected |
| `history.test.ts` | Diff/apply round trips (add, delete, move, nested openings); drawing never copied; store undo/redo labels |
| `storage.test.ts` | Autosave save/resume; 8 MB drawing; legacy v2 localStorage migration; refused storage gives a readable reason; clear |
| `geometry.test.ts` | Length/direction, projection, pieces around (overlapping) openings, wall bounds, room under a point |
| `env-model.test.ts` | Environment: default plot, three-neighbour limit (on add and on open), neighbours outside the plot for every street direction, overlap warnings, flat ground under the building for slopes/raised/sculpting, bilinear heights, painting, save/restore, old files without an environment, undo of a move, rescale |

Still to add: `match.scoreCandidate` on synthetic masks; a performance budget test.

## 4. Mapping to the brief's acceptance criteria

| Criterion | Covered by |
|---|---|
| A. Upload and analysis | checks 1–2, 26–31 |
| B. 2D editing | 11–17 |
| C. 3D generation | 3, 6, 7 |
| D. Select and manipulate 3D objects | environment suite (people, trees); building objects: *Phase 1* |
| E. Wall properties with accurate dimensions | *Phase 1: to add* (exact-length field exists in 2D, manual) |
| F. 2D ↔ 3D sync | *Phase 1: to add* |
| G. Undo / redo | 12, 13; unit: history |
| H. Save / restore without loss | 10, 19–25; unit: model, storage |
| I. Furniture place / reposition | outdoor furniture: environment suite; indoor: *Phase 1* |
| J. Materials | *Phase 4: to add* |
| K. Orbit and walk | 4, 5 |
| L. GLB valid | 9 |
| M. Build plus regression | the whole run |
| N. Performance | measured: 3D rebuild 6–24 ms (software GL), 13 geometries, 50–85 draw calls; *a budget test to add* |
| O. Privacy | runs under the production CSP (`connect-src 'self'`); no third-party requests |
