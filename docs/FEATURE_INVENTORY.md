# Ramani 3D — Feature Inventory

**As of commit `31a61e6` (end of Phase 0, 1 December 2026).** Entries changed in Phase 0 say "since P0.x".

**Status key:**
- ✅ **verified:** passed the automated regression run on the production build (`tests/e2e/regression.py`).
- ✅ **manual:** verified by hand or by a scripted check on 1 December 2026.
- ⚠️ **degraded:** works with known failures.
- ⏸ **off:** switched off.
- ❓ **unverified:** not exercised.

**Regression risk:** how likely the planned Phase 0/1 changes are to break the feature (H/M/L).

---

## Input and analysis

### F1. Upload: PDF, PNG, JPG, WebP, drag-and-drop
- **Implementation:** file input and window drop handler. Images are downscaled to 2400 px. A PDF has page 1 rendered by pdf.js, and its text layer is extracted.
- **Files:** `io.ts`, `main.ts` (openPlan).
- **Dependencies:** pdfjs-dist.
- **Status:**
  - ✅ verified (PDF, PNG); ⚠️ JPG scan-like (see F3).
  - ❓ drag-and-drop.
- **Limits:**
  - Page 1 only.
  - 40 MB cap.
  - No DWG, DXF or IFC.
- **Improvements:** pick the PDF page; multi-page sets.
- **Risk:** M. Moving to the metre model changes what upload produces.

### F2. Demo house
- **Files:** `sample.ts`, `main.ts`.
- **Status:** ✅ verified (14 walls, 19 openings, 6 rooms).
- **Risk:** L.

### F3. Wall, door and window detection (pixel reading)
- **Implementation:**
  - Ink mask: Otsu threshold, distance transform, wall mask and wall runs.
  - Collinear joins across gaps: a window if thin lines run along the gap (any length); a door if a swing is drawn (swing mode is learned per drawing).
  - Walls are extended to meet other walls, and loose groups are dropped.
  - 5 sensitivities are run and scored.
- **Files:** `detect.ts`, `learn.ts`.
- **Status:**
  - ✅ manual on the A-101 CAD PDF: all doors and windows except the linen cupboard door.
  - ✅ verified on the demo.
  - ⚠️ on the scan-like JPG: 64 walls, because stray strokes become walls.
- **Limits:**
  - Straight walls only, axis-aligned.
  - Messy scans and photos.
  - Rotated plans.
- **Risk:** L if left untouched (it should be).

### F4. Label reading: room names and scale
- **Implementation:**
  - Text comes from the PDF text layer or on-device Tesseract OCR, with sparse-text mode and a 90 s limit.
  - Room names are matched with English and Swahili keywords.
  - Scale comes from the largest mm dimension outside the building, or from "A × B m" room sizes, plausibility-checked against the wall-thickness guess.
- **Files:** `ocr.ts`, `labels.ts`, `pipeline.ts`, `scripts/copy-ocr.mjs`.
- **Dependencies:** tesseract.js, @tesseract.js-data/eng.
- **Status:**
  - ✅ manual on A-101: 13 of 13 names; scale within 0.1%.
  - ⚠️ demo plan: 3 of 8 names, and its metre dimensions ("7.00") are ignored.
- **Limits:**
  - Metre-formatted dimensions aren't parsed.
  - Rotated text isn't read.
  - About 7 MB to download on first use.
- **Risk:** L.

### F5. Reading check and best-reading choice
- **Implementation:** score = ink recall ×0.25 + precision ×0.2 + named rooms closed ×0.3 + walls joined ×0.25.
- **Files:** `match.ts`, `pipeline.ts`.
- **Status:** ✅ verified.
- **Risk:** L.

### F6. Claude plan reading (read + 2 self-checks)
- **Files:** `ai.ts`, `api/read-plan.ts`, `api/health.ts`, `config.ts`.
- **Status:** ⏸ off. It was never confirmed against the real API: the key check failed fast before it was switched off.
- **Limits:**
  - Writes into the model with no preview or approval.
  - Sends the plan to a third party, needing explicit consent (the brief's rule).
- **Risk:** L while off.

### F7. Build screen (at least 20 s)
- **Files:** `loader.ts`, `main.ts`.
- **Status:** ✅ verified (22.6 s on the demo).
- **Risk:** L.

## 2D editing (the Edit plan steps)

### F8. Scale calibration (measure tool)
- **Files:** `editor.ts` (scale tool), `main.ts` (dialog).
- **Status:** ✅ verified (14 m line measured as 7 m halves the plan; undo restores it).
- **Behaviour (since P0.2):** the model is in metres. Setting the scale changes the drawing's metres-per-pixel and scales plan lengths with it, so walls stay on the drawing. Heights don't change. Undoable ("Set scale").
- **Risk:** L.

### F9. Walls
- **Tools:**
  - Draw by dragging or by clicking point to point (run).
  - 15° angle steps.
  - Snapping to wall ends, points along walls and line-ups, with guides.
  - Trace from the drawing.
  - Room rectangle.
  - Move, with joined walls following.
  - Split.
  - Thickness presets.
  - Exact length.
  - Delete.
- **Files:** `editor.ts`, `main.ts` (inspector).
- **Status:**
  - ✅ verified: draw, undo, redo, trace.
  - ✅ manual: run, room, move, split, guides.
- **Limits:**
  - Straight walls only.
  - No wall height per wall.
  - No multi-select.
- **Risk:** **H.** This is the core of Phase 1.

### F10. Doors and windows
- **Doors:** single, double, sliding or open; hinge and swing flip (X / Shift+X); head height.
- **Windows:** casement, sliding, fixed or louvre; sill and head heights.
- **Both:** width presets, drag-resize, swing symbols on the plan.
- **Files:** `editor.ts`, `main.ts`, `types.ts`, `viewer.ts`.
- **Status:** ✅ verified: add a door and a window. ✅ manual: types, flip, resize, 3D types.
- **Risk:** M.

### F11. Rooms and names
- **Implementation:** rooms are found by flood fill; labels give name and type; open-plan spaces take "Main + second" names.
- **Files:** `rooms.ts`, `editor.ts`, `main.ts`.
- **Status:** ✅ verified (label tool).
- **Limits:** room IDs aren't stable, and rooms aren't stored.
- **Risk:** **H.** The canonical model must store rooms with stable IDs.

### F12. Main entrance
- **Implementation:** exterior doors are found as candidates; the user picks one; the widest is suggested.
- **Files:** `rooms.ts`, `editor.ts`, `main.ts`, `viewer.ts`.
- **Status:** ✅ verified (candidates offered).
- **Risk:** M.

### F13. Undo / redo
- **Implementation (since P0.3):** a Zustand store records each commit as a labelled diff (only what changed, never the drawing), 200 deep. Undo and redo say what they did ("Undone: draw wall").
- **Files:** `store.ts`, `history.ts`, `main.ts`.
- **Status:** ✅ verified (e2e draw/undo/redo, scale undo; 10 unit tests).
- **Risk:** L.

### F14. Pan, zoom, pinch, fit
- **Files:** `editor.ts`.
- **Status:** ✅ manual (mouse); ❓ pinch.
- **Risk:** L.

### F15. Keyboard shortcuts
- **Shortcuts:**

  | Keys | Action |
  |---|---|
  | V / W / T / R / D / N / L / S / H / E | Tools |
  | F | Fit |
  | X, Shift+X | Flip door swing / hinge |
  | Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y | Undo / redo |
  | Delete | Delete selection |
  | Esc | Cancel or end the current action |
  | W A S D, Shift | Move in walk mode, faster with Shift |
- **Files:** `main.ts`, `viewer.ts`.
- **Status:** ✅ partly verified (S, W, T, D, N, L, Ctrl+Z, Ctrl+Shift+Z).
- **Risk:** M. W is both "Wall" in the editor and "forward" in walk mode; it's kept separate today by context.

## 3D studio

### F16. 3D build
- **Builds:**
  - Walls with openings and the door/window types.
  - Floors by room type and red wall caps.
  - The entrance: landing, canopy and light strip.
  - Room labels.
- **Files:** `viewer.ts`.
- **Status:** ✅ verified.
- **Limits:** a full rebuild per change, measured at 6–24 ms.
- **Context loss (since P0.4):** a lost GPU context is reported, then recovered (environment rebuilt, model redrawn), with "Restart 3D view" if it doesn't come back in 4 s. ✅ verified.
- **Risk:** **H.** Phase 1 moves editing into 3D.

### F17. Orbit, turntable, walk-through with collision, touch pad
- **Files:** `viewer.ts`.
- **Status:**
  - ✅ verified: walk on/off, collision solids.
  - ✅ manual, earlier session: you can't walk through walls, and you can pass through doorways.
- **Risk:** M.

### F18. Roof styles: none, flat, gable, hip, shed
- **Files:** `roof.ts`, `viewer.ts`.
- **Status:** ✅ verified (all switch, no errors); ✅ manual (renders checked on A-101).
- **Limits:**
  - Not stored in the project.
  - Rectangle decomposition only.
  - No custom roofs.
- **Risk:** M.

### F19. Furniture (auto-laid-out)
- **Implementation:** boxes laid out per room type; zones are split in open-plan spaces; door swings and windows kept clear.
- **Files:** `viewer.ts`.
- **Status:** ✅ manual (A-101 top view).
- **Limits:** not objects. They can't be selected, moved or persisted, and there are no real models.
- **Risk:** **H.** Phase 1/3 turns these into placed, stored objects.

### F20. Labels, drawing underlay, wall height, full screen
- **Files:** `viewer.ts`, `main.ts`.
- **Status:** ✅ manual; ❓ full screen.
- **Risk:** L.

## Output and persistence

### F21. Snapshot PNG
- **Status:** ✅ verified (valid PNG).
- **Risk:** L.

### F22. GLB export (zipped)
- **Files:** `viewer.ts` (GLTFExporter), `main.ts`, fflate.
- **Status:** ✅ verified (valid glTF binary).
- **Limits:** a zip rather than a bare .glb.
- **Risk:** M.

### F23. Project save / open (`*.ramani.json`, v3)
- **Status:** ✅ verified (v3 reopens with the same walls; a v2 file opens and is converted to metres).
- **Risk:** L. Covered by e2e and unit tests on a v2 fixture.

### F24. Autosave and "Continue your last plan"
- **Implementation (since P0.4):** IndexedDB, written on every commit. Old localStorage autosaves (v3 and v2) are moved across once.
- **Status:** ✅ verified (resume; 8 MB drawing; v2 migration; refused save shows a lasting notice with "Save a copy").
- **Limits:** one slot; nothing for the demo.
- **Risk:** L.

## Platform

### F25. Status page and footer status dot
- **Files:** `status.ts`, `status.html`, `api/health.ts`, `main.ts`.
- **Status:** ✅ verified.
- **Risk:** L.

### F26. Security headers, privacy, self-hosted OCR
- **Files:** `vercel.json`, `scripts/copy-ocr.mjs`.
- **Status:** ✅ verified (the regression runs under the real CSP).
- **Risk:** M. New assets (GLB furniture, textures) must stay same-origin.

### F27. Phone and tablet layout
- **What:** bottom-sheet step panel (small/half/full) on phones; side panel on landscape phones; compact 3D-view controls; Environment Studio with library and details sheets; touch wording and help.
- **Files:** `style.css`, `index.html`, `main.ts` (sheet), `env/ui/*`.
- **Status:** ✅ verified (`tests/e2e/phone.py`, 29 checks, emulated touch devices). Real phones: manual.
- **Risk:** M (many breakpoints: ≤860 px portrait, ≤600 px, ≤520 px-high landscape, coarse pointers).

### F28. claude.ai artifact build (single file + `ocr/`)
- **Status:** ❓ published, not verified in the real viewer.
- **Risk:** L.

## Environment Studio (added 2 December 2026)

All verified by `tests/e2e/environment.py` (39 checks) unless marked otherwise. Files: `src/env/*`, `src/env/ui/*`, `viewer.ts`.

### F29. Environment Studio workspace
- **What:** the *Environment* button in the 3D view opens a workspace with a library (left), the model (centre), properties (right), presets/time/quality/toggles (top), tools (under the top bar) and a status line with a frame-rate readout.
- **Status:** ✅ verified (opens with a default neighbourhood; thumbnails render). ✅ manual: desktop and phone layouts.
- **Risk:** M (React panels around the imperative viewer).

### F30. 3D people
- **What:** five characters, three builds, five outfits, colours; seven animations with speed; on the ground or indoor floor; size limited to 85–115 %.
- **Status:** ✅ verified (add, ground placement, animation plays, move, rotate, walk, gizmo move, undo, duplicate, delete; still on the ground after a slope).
- **Limits:** stylised, built in code (see `OUTSTANDING_ISSUES.md` E1); seated people don't snap to seats.

### F31. Trees, plants, outdoor objects and lights
- **Status:** ✅ verified (drag-and-drop a tree, resize). ✅ manual: every asset rendered in the presets and thumbnails.

### F32. Grass and ground painting; planting zones
- **Status:** ✅ verified (paint dry grass; grass instances appear; planting zone of instanced plants).

### F33. Terrain
- **Status:** ✅ verified (slope; ground under the building stays at the floor).
- **Limits:** the raise/lower/smooth/flatten brushes are ✅ manual only.

### F34. Roads, driveways, paths, walls, fences, hedges
- **Status:** ✅ verified through the presets (six lines each). Drawing point to point is ✅ manual.

### F35. Neighbouring houses (max 3)
- **Status:** ✅ verified (three by default; add behind; overlap warning; a file with five opens with three). Unit-tested: limit, placement outside the plot for every street direction.

### F36. Presets, time of day, quality, visibility
- **Status:** ✅ verified (apply Japanese and undo it; night lamps; Low quality drops grass and animation; surroundings off/on; people out of view not animated).

### F37. Save, restore, autosave, export with surroundings
- **Status:** ✅ verified (project file holds the environment; reopening gives the same; autosave survives a reload; GLB has the building, surroundings and skinned people). The building's walls, openings, labels and 3D geometry are checked unchanged after all environment edits.

## Tool refinements (added 3 December 2026)

### F50. Reading: lettering, outline and metric scale
- **Files:** `textmask.ts` (paint text out, read again), `labels.ts` (`interpret` with the building outline, `dimMetres`, areas, `scaleFromText`, `dropTextWalls`, `dropOutsideHairlines`), `detect.ts` (`keepConnected` drops far-off groups), `io.ts` (turned PDF text), `pipeline.ts` (entrance by the foyer).
- **Status:** ✅ verified (unit tests; villa sheets in the regression plan; `regression.py` unchanged at 32/33).

### F51. Wall tool: typed lengths and angle
- **Files:** `editor.ts` (`keyInput`, `drawWallDraft`), `main.ts` (keys).
- **Status:** ✅ verified (`tools.py`). Keyboard only; on touch screens the tag shows length and angle without the typing hint.

### F52. Nudge with the arrow keys
- **Files:** `editor.ts` (`nudge`), `main.ts`.
- **Status:** ✅ verified (`tools.py`). Walls move across themselves only; doors and windows slide along their wall; names move freely.

### F53. Door and window gaps
- **Files:** `geometry.ts` (`endInset`, `freeStretch`, `endNames`), `editor.ts` (`gapTags`, centre snap), `main.ts` (Gap fields, Centre in its gap).
- **Status:** ✅ verified (`tools.py`).

### F54. Tape measure
- **Files:** `editor.ts` (tool `tape`), `main.ts` (tool list, key M).
- **Status:** ✅ verified (`tools.py`).

### F55. Studio snapping and handles
- **Files:** `viewer.ts` (`setSnap`, `setHandles`, handle dragging), `env/handles.ts`, `env/ui/Studio.tsx`, `env/ui/Inspector.tsx`.
- **Status:** ✅ verified (`environment.py`, `handles.test.ts`). Neighbouring houses still use fields only (E2).

### F56. Storage racks (model-file assets)
- **Files:** `env/assets/storage-racks.glb` (from the owner's `Storage_racks.fbx`), `env/files.ts` (load once, share, placeholder), `env/catalog.ts` (Storage tab, five racks, finishes), `env/builders.ts` (`makeFileObject`), `env/scene.ts` (rebuild on load), `env/thumbs.ts`, `viewer.ts` (solid in walk mode), `env/ui/Studio.tsx` (placed square).
- **Status:** ✅ verified (`racks.test.ts`, `tests/e2e/furniture.py`).

### F57. Interior furniture
- **Files:** `env/interior.ts` (38 pieces built in code, merged per material), `env/catalog.ts` (Interior tab, finishes, `walkable`), `env/builders.ts` (`partsOf` hook), `viewer.ts` (solids; `syncAutoFurniture` hides a room's automatic furniture when real furniture is placed in it).
- **Status:** ✅ verified (`interior.test.ts` builds every piece in every finish and checks its size; `tests/e2e/furniture.py` 21/21).
- **Limits:** the automatic room furniture is still simple shapes. Upper floors: choose the floor in the Studio (F60).

### F58. Drawings: PDF sheets and DXF
- **Files:** `drawing/plan.ts` (wall outlines by polygon union, door and window symbols, room names and areas, dimension chains), `drawing/pdf.ts` (vector PDF writer, base-14 Helvetica, deflated streams), `drawing/sheet.ts` (paper, scale fitting, border, title block, north arrow, scale bar), `drawing/dxf.ts` (R12 ASCII, NCS layers, mm), `main.ts` (Drawings dialog; `project.sheet` remembers the title block). Depends on `polygon-clipping` (MIT), loaded only when drawing.
- **Status:** ✅ verified (`drawing.test.ts`; `tests/e2e/drawings.py` 16/16; the demo house and the Mbweni villa read from its PDF, both checked by eye as PDF and DXF).

### F59. IFC export
- **Files:** `drawing/ifc.ts`. **Status:** ✅ verified (`drawing.test.ts`; `tests/e2e/drawings.py` validates with IfcOpenShell).

### F60. Dimension tool
- **Files:** `editor.ts` (tool `dim`, `dimSvg`), `model.ts` (`Level.dims`), `drawing/plan.ts` (`alignedDim`), `main.ts` (inspector, delete). **Status:** ✅ verified (`tools.py`, `drawing.test.ts`).

### F61. Wall build-ups
- **Files:** `build/walltypes.ts`, `types.ts` (`Wall.kind`), `main.ts` (inspector). **Status:** ✅ verified (`tools.py`).

### F60. Floors and stairs
- **Files:** `build/levels.ts` (storey heights, stairs, adding and aligning floors, footprints), `editor.ts` (Stair tool U, per-floor drawings, UP/DN), `main.ts` (floor bar, Add floor and Floor settings dialogs, stair inspector, 3D Show picker), `viewer.ts` (floors at their levels, slabs with stair holes, steps, walk-mode climbing), `env/ui/Studio.tsx` (Floor picker), `drawing/plan.ts`, `dxf.ts`, `ifc.ts` (stairs).
- **Status:** ✅ verified (`levels.test.ts`, `drawing.test.ts`, `tests/e2e/floors.py` 27/27; the two-floor IFC validated with IfcOpenShell).

### F61. Elevations, sections and roof plan
- **Files:** `drawing/views.ts` (hidden-line painting with polygon clipping, `elevationDrawing`, `sectionCuts`, `sectionDrawing`, `roofPlanDrawing`, `cutMarks`), `roof.ts` (`roofGeometry`, pitch and overhang), `drawing/sheet.ts` (packing views onto sheets, numbering), `drawing/dxf.ts` (view layers), `main.ts` (Drawings dialog choices; roof pitch and eaves in the 3D view).
- **Status:** ✅ verified (`drawing.test.ts`: widths, hidden walls, levels, ridge height, cuts, sheet numbering, DXF layers; `tests/e2e/drawings.py` 24/24; hip, gable, mono-pitch and flat sets checked by eye).

### F62. Cost estimate (bill of quantities in TZS)
- **Files:** `boq/boq.ts` (measuring from the model, recipes, pricing, totals, materials, CSV), `boq/prices.ts` (price list with sources), `boq/pdf.ts` (A4 bill), `boq/panel.ts` (Cost panel: bill, materials, price list, settings), `main.ts` (Cost button; Ctrl+Z in the 3D view), `model.ts` (`project.boq`).
- **Status:** ✅ verified (`boq.test.ts` 9; `tests/e2e/cost.py` 15/15; the bill PDF checked by eye).

### F63. Site, rule checks and permit set
- **Files:** `rules/rules.ts` (standards with sources, the plot, setbacks, coverage, plot ratio, room checks), `rules/panel.ts` (Site & rules panel), `editor.ts` (`flags`, `fitPlan`), `drawing/permit.ts` (site plan, location plan, cover data), `drawing/sheet.ts` (permit set: cover, numbering, 1:100 plans, 1:50 sections, council in the title block), `main.ts` (floor-bar button and badge, Drawings option), `model.ts` (`project.site`).
- **Status:** ✅ verified (`rules.test.ts` 6; `tests/e2e/rules.py` 18/18; the permit set checked by eye on A2).

### F64. Real prices: quotes, price sheets, price book, likely range
- **Files:** `boq/quotes.ts` (request text, WhatsApp link, reading replies and amounts, matching descriptions in English and Swahili, CSV and Excel price sheets, the price book in localStorage), `boq/prices.ts` (sources, ages, uncertainty, Swahili names, kinds of supplier), `boq/boq.ts` (likely range, source shares, old prices), `boq/panel.ts` (Quotes tab, price book bar, review table), `boq/pdf.ts`.
- **Status:** ✅ verified (`quotes.test.ts` 7; `tests/e2e/cost.py` 29/29 including an Excel price sheet in Swahili).


### F65. Rosso Glass design, responsive for desktop, iPhone and Android
- **Files:** `style.css` (tokens: one racing red on graphite or paper, glass panels, Inter and Inter Tight, rounded cards and pill controls; segmented stepper and tabs; floating control dock in the 3D view with a drive-mode dial; phone bottom sheets for the step panel and dialogs; icon tab bar on phones; safe areas; 44 px touch targets; 16 px fields so iOS does not zoom), `index.html` and `status.html` (brand mark, icons on the 3D actions, figures panel, home-screen app meta, theme colour per light or dark), `main.ts` (`showTele`: floor area, floors, rooms and the estimate in the 3D view on wide screens; tool how-to shown only on the active tool), `public/` (favicon, 192 and 512 icons, maskable icon, Apple touch icon, manifest).
- **Status:** ✅ verified (all e2e suites, including `phone.py` 29/29 at 390×844, 360×740 and 844×390; checked by eye at 1440×900 light and dark, 390×844 and 360×800).

### F66. Demo buildings, interior finishes, voids, railings and the cutaway
- **Files:** `demos.ts` (five buildings described as rooms and doors; walls, windows and names worked out from them), `finish.ts` (Classic, Dark luxe, Bright gallery, Warm modern: walls, floors, kitchen, furniture colours, lighting), `viewer.ts` (finish materials with marble, herringbone and deck textures; per-room finish; pendants, cove strips, track spots, ring light; voids in slabs with railings and walk blocking; stair railings and open treads; per-wall heights; cutaway with per-floor clipping planes, red wall sections and a lifting roof), `editor.ts` (Void tool), `main.ts` (demo gallery, Cutaway chip, Finish picker, room finish, void and stair inspector), `env/interior.ts` and `env/catalog.ts` (island, pendants, ring light, track spots, fireplace), `model.ts` (`project.finish`, `level.voids`), `types.ts` (`wall.h`, `label.finish`), `build/levels.ts` (`stair.rail`, `stair.open`).
- **Status:** ✅ verified (`demos.test.ts` 6, `interior.test.ts`; `tests/e2e/demos.py` 44/44; every demo checked by eye in 3D, open and cut away).

### F67. House colours and finishing materials
- **Files:** `palette.ts` (facades, roof coverings, floor materials, paints, presets; `chosenFloor`, `finishFloor`), `palette-panel.ts` (the panel), `viewer.ts` (outside faces split from each outside wall and given the facade or feature material with tinted textures; roof coverings; frames, door and inside walls; floor materials; `setInset` keeps the model clear of the panel), `boq/boq.ts` and `boq/prices.ts` (facade, feature, roof and floor lines and prices), `main.ts` (Colours button, room floor picker), `model.ts` (`project.palette`), `types.ts` (`label.floor`).
- **Status:** ✅ verified (`palette.test.ts` 4; `tests/e2e/demos.py` 55/55; checked by eye in all seven palettes on desktop and phone).

### F68. Interiors after the reference photos; fold-away 3D controls
- **Files:** `finish.ts` (`look` per finish: kitchen, island, living, fireplace, chair backs; `downlights`; White luxe), `viewer.ts` (modern living, dining and kitchen layouts, spot bar and glass pendants, downlights, wall-backed kitchen runs, all-or-nothing groups), `demos.ts` (townhouse in White luxe), `index.html`, `main.ts` and `style.css` (`#dockMin`, folded state kept in `ramani.dockMin`).
- **Status:** ✅ verified (`tests/e2e/demos.py` 58/58, `phone.py`, `furniture.py`; each finish checked by eye against its photo).
