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

### Checks and the last result (1 December 2026, commit `92dd6eb`): 25 of 26 pass

| # | Check | Result |
|---|---|---|
| 1 | Demo: build screen ≥ 20 s, then the 3D view | PASS (22.6 s) |
| 2 | Demo: walls, openings, rooms read | PASS (14 · 19 · 6) |
| 3 | 3D model has meshes | PASS |
| 4 | Walk mode on and back to orbit | PASS |
| 5 | Collision solids exist | PASS |
| 6 | Roof styles switch with no errors | PASS |
| 7 | Snapshot is a valid PNG | PASS |
| 8 | GLB export: zip holds a valid `glTF` binary | PASS |
| 9 | Save: project JSON (`app`, `v: 2`, walls) | PASS |
| 10 | Scale: measuring 700 px as 14 m gives 0.02 m/px | PASS |
| 11 | Walls: draw → undo → redo | PASS |
| 12 | Walls: trace adds a wall from the drawing | PASS |
| 13 | Openings: add a door and a window | PASS |
| 14 | Rooms: the name tool adds a label | PASS |
| 15 | Entrance: candidates offered | PASS |
| 16 | Demo journey: no page errors | PASS |
| 17 | Restore: the saved JSON reopens with the same walls | PASS |
| 18 | Autosave: edits survive a reload via "Continue your last plan" | PASS |
| 19–20 | Upload PDF: content plus no errors | PASS |
| 21–22 | Upload PNG: content plus no errors | PASS |
| 23 | Upload scan-like JPG: content | **FAIL (known):** 64 walls and 0 labels; stray strokes read as walls (see F3 and F4 in the inventory) |
| 24 | Upload scan-like JPG: no errors | PASS |
| 25 | Phone: no sideways scrolling | PASS |
| 26 | Status page resolves | PASS |

**Manual reference run, same day:** the A-101 ground-floor CAD PDF (client drawing, not in the repo) gave 19 walls, 10 doors, 14 windows and 13 of 13 room names, with the scale read from the 14.00 m dimension. That's within 0.1% of the true scale.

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

## 3. Unit tests: none yet (Phase 0 adds them)

Planned first (Vitest):

- Geometry helpers: projection, pieces around openings, joins.
- `findRooms`: areas on known plans, open-plan naming.
- `labels.interpret` / `scaleFromText`: English and Swahili names, mm dimensions, room sizes.
- `match.scoreCandidate` on synthetic masks.
- Serialisation: v2 round trip; **v2 → v3 migration** on saved v2 fixtures.
- Undo/redo commands (Phase 0.3).

## 4. Mapping to the brief's acceptance criteria

| Criterion | Covered by |
|---|---|
| A. Upload and analysis | checks 1–2, 19–24 |
| B. 2D editing | 10–15 |
| C. 3D generation | 3, 6 |
| D. Select and manipulate 3D objects | *Phase 1: to add* |
| E. Wall properties with accurate dimensions | *Phase 1: to add* (exact-length field exists in 2D, manual) |
| F. 2D ↔ 3D sync | *Phase 1: to add* |
| G. Undo / redo | 11 |
| H. Save / restore without loss | 9, 17, 18 |
| I. Furniture place / reposition | *Phase 1: to add* |
| J. Materials | *Phase 4: to add* |
| K. Orbit and walk | 4, 5 |
| L. GLB valid | 8 |
| M. Build plus regression | the whole run |
| N. Performance | measured: 3D rebuild 6–24 ms (software GL), 13 geometries, 50–85 draw calls; *a budget test to add* |
| O. Privacy | runs under the production CSP (`connect-src 'self'`); no third-party requests |
