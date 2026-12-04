# Ramani 3D — Outstanding Issues

Known problems and gaps that are not fixed yet. Updated at the end of each phase.
**Last updated:** 4 December 2026, drawings (PDF sheets and DXF).

Severity: **High** — wrong result a person will likely meet; **Medium** — wrong result in some plans, or a missing safeguard; **Low** — rough edge.

## Plan reading

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| R1 | **Scanned or photographed plans read badly.** Stray thick strokes (furniture, hatching, text) become walls, and no labels are read. | High | e2e check 30 fails: the scan-like JPG gives 64 walls, 0 labels. | Phase 3 (reading): stroke filtering, and the Claude path with approve-before-apply once re-enabled with consent. |
| R3 | Rotated text is read from PDF text layers, but text recognition on images still reads only level text. | Low | `ocr.ts`. | Phase 3. |
| R4 | OCR finds only some room names on raster plans (3 of 8 on the demo PNG). PDF text layers read fully (13 of 13 on A-101). | Medium | e2e "Upload PNG" detail: 3 labels. | Phase 3. |
| R5 | On A-101 the linen-cupboard door is missed. | Low | Manual run on the client PDF. | Phase 3. |
| R6 | Open-plan spaces with wide openings (living + family + foyer) read as one room, named after the main two. Their area is the sum. | Medium | Mbweni villa ground floor: "Living Room + Family Room 302 m²". | Phase 3: split a space at the dashed line between its names. |
| R7 | Room areas come out 3–6 % under the clear floor area (the room grid is coarse beside thick-inked walls). Written areas on drawings run to wall centres, so they read 15–20 % above ours. | Low | Villa: Bedroom 1 27.3 m² measured vs 28.8 m² clear, 33.0 m² written. | Phase 3. |
| R8 | About four extra doors on the villa plans (stair treads and the loggia columns' gaps). | Low | Villa ground floor: 22 doors found, about 19 real. | Phase 3. |

## Editing and model

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| M1 | 3D is view-only: no selection or editing in 3D. | High (brief's first priority) | — | Phase 1, steps 2–4. |
| M2 | Unnamed rooms have positional ids that change when walls change. Named rooms are stable (`room-<labelId>`). | Medium | `rooms.ts`. | Phase 1 (stored rooms, when something references them). |
| M3 | The 3D view's automatic room furniture is still generated on each rebuild as simple shapes and can't be moved. Real furniture can now be placed, moved and saved from the Environment Studio's Interior tab, and the automatic set steps aside in those rooms. | Low | `viewer.ts`. | Phase 1, step 4: seed rooms with real pieces instead of shapes. |
| M4 | Every change rebuilds the whole 3D scene (6–24 ms on a house; will grow with furniture). | Low today | Measured in the audit. | Phase 1, step 6. |
| M5 | Only one autosave slot; no project list or versions. | Medium | `storage.ts`. | Phase 6 (projects dashboard). |
| M6 | `main.ts` is about 1,000 lines of hand-built UI. | Medium (maintainability) | — | Phase 1, step 1 (React shell). |

## Environment Studio

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| E1 | The built-in people are made in code: clearly 3D and animated, but stylised. The plan is to swap in Quaternius' CC0 "Universal Base Characters" + "Universal Animation Library" once the zips are attached (the workspace can't download them). The catalogue has a `file` field for this; the GLB loader and bone-name mapping are written when the files arrive. | Medium | Screenshots in this session. | When the files are attached. |
| E2 | Neighbouring houses are still moved with fields only (distance, slide, rotation), not with handles. Lines and planting zones now have drag handles; objects have the move/rotate/resize gizmo. | Low | `viewer.ts` select(). | Phase 1 (3D selection for everything). |
| E3 | Seated people don't snap to the nearest bench or chair; they sit at 45 cm where they are placed. | Low | Presets place them on seats. | Later. |
| E4 | Frame rate was only measured under software rendering (2–4 fps for a full preset). Not yet measured on a real GPU or a low-end phone. Low quality turns off grass and animation for weak devices. | Medium | e2e readout. | Measure on real devices. |
| E5 | GLB export: people go out in their current pose without animations, and the terrain in its base colour (the painted blend is a custom shader). | Low | `scene.ts` exportPrep. | Bake the ground to a texture on export. |
| E6 | Saved custom presets live in this browser (localStorage), not in the project file. | Low | `presets.ts`. | Move to IndexedDB / project with the projects dashboard. |
| E7 | Neighbouring houses are simple massing models by design (secondary), with no interiors. | Low | — | — |
| E8 | The storage racks come from a model file the project owner supplied (`Storage_racks.fbx`, a Blender 3.2 export). Its original source and licence aren't recorded; confirm them before a public release. The file had no textures, so the racks use the app's plain finishes. | Medium (licence) | `catalog.ts` source/licence fields. | Owner to confirm. |
| E9 | Racks are one piece each: shelves can't be moved or counted, and nothing can be put on them. | Low | — | Later, if needed. |
| E10 | Furniture already placed doesn't move with its floor when the floor's level changes in Floor settings; set its *Above ground* again. | Low | `Studio.tsx` floor picker. | Store the floor on the object. |
| E11 | The Studio still frames the whole plot: to furnish a room you zoom in, and with the roof on (the default) the inside is hidden. Choose Roof: none in the 3D view first. | Low | — | A "look inside" view in the Studio. |

## Drawings

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| D1 | The plot is a rectangle placed square to the house; irregular or angled plots can't be drawn yet, and the location plan is a sketch (no survey map or GIS). | Medium | `rules.ts` plotCorners, `permit.ts`. | Plot corners from the survey plan or coordinates. |
| D8 | Elevations and sections show the main roof only: the entrance canopy, steps, plinth and external finishes (render, tiles) aren't drawn, and walls are lines without hatching. The roof is built on the top floor's footprint, so a lower part of the house that sticks out has no roof of its own. | Medium | `views.ts`, `roof.ts` footprint. | Roofs per floor; finishes with the bill of quantities. |
| D9 | Section cuts are chosen automatically (two, straight across); they can't yet be moved or added. | Low | `sectionCuts`. | A section tool on the plan. |
| D2 | Dimensions are drawn as lines and text, not CAD dimension objects, so they don't update when the DXF is edited. | Medium | `dxf.ts`. | Move the DXF to R2000+ with DIMENSION entities and hatching. |
| D3 | Automatic chains cover walls that run straight across or down; angled walls and internal room-by-room sizes need the Dimension tool. | Low | `plan.ts` dimensions(). | Automatic internal chains. |
| D4 | On a large plan at 1:200, short dimension figures and room names in small rooms can overlap. Choosing A1 or A2 at 1:100 avoids it. | Low | Mbweni villa on A3. | Smarter placement. |
| D6 | Stairs have no handrails or balustrades, in 3D or on the drawings, and the hole in the slab above has no guard rail. A stair through a wall is not flagged. | Medium | `levels.ts`, `viewer.ts`. | With the rule checks (section 4). |
| D7 | Stairs are straight or U-turn only; no L-shaped, winder or spiral stairs, and no external stairs. | Low | `stairShape`. | Later. |
| D5 | IFC doors and windows are simple panels (no frames or leaves), and spaces are the clear floor between walls. | Low | `ifc.ts`. | With door and window families. |

## Rules and permits

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| P1 | The GN 93 figures (setbacks, coverage, plot ratio by density) were read from the gazette PDF whose table cells are split across lines; check them against a clean copy of the gazette before relying on them. Plot size bands follow the same table. | Medium | `rules.ts` DENSITIES. | Owner or a planner to confirm. |
| P2 | Not checked: parking, fire escape and travel distances, stair dimensions in law, accessibility, septic tank and soak-pit distances, building height near airports, and each council's own by-laws. | Medium | — | Add as the councils' checklists are gathered. |
| P3 | The council names offered are a list to pick from or type over; check the council's current name and its submission rules (number of copies, paper, fees) before submitting. | Low | `COUNCILS`. | — |

## Cost estimate

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| Q1 | About two thirds of the default prices are estimates marked "check with your supplier"; only cement, blocks, roofing sheets, aluminium windows, tiles, Y12 bars and day rates come from published 2026 figures. | Medium | `boq/prices.ts` basis notes. | Owner to supply a current supplier price list; NCC basic price lists when published for Dar es Salaam. |
| Q2 | Foundations are strip footings on firm ground everywhere, with assumed reinforcement rates (kg/m³); no columns, lintels or beams over wide openings. A structural engineer's design will change these. | Medium | `boq/boq.ts`. | Footing and frame options. |
| Q3 | Services are allowances per m² and per room, not measured; external works, septic tank, water tank and fence are left out. | Medium | — | Site items with the plot (section 4). |

## Platform and verification

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| P1 | Claude reading is off (`CLAUDE_ENABLED = false`). It was never confirmed against the real API, writes straight into the model without approval, and its prompts are duplicated in `ai.ts` and `api/read-plan.ts`. Drawings must not be sent without explicit consent. | Medium | `config.ts`, audit §5. | Phase 3, with a consent step and approve-before-apply. |
| P2 | The claude.ai artifact build hasn't been checked in the real artifact viewer since the OCR change. | Low | Feature inventory F28. | Next artifact publish. |
| P3 | Phone layouts are tested on emulated touch devices (`tests/e2e/phone.py`); pinch zoom and the walk pad's movement, and real iPhone Safari / Android Chrome, are still checked by hand. | Low | Regression plan. | Try on real phones. |
| P4 | No performance budget test; numbers are from one measurement. | Low | Regression plan §4 (N). | Phase 1. |
| P5 | The PDF reader chunk is about 500 KB gzipped (loaded only when a PDF is opened). | Low | Build output. | Watch; consider a lighter text-only path in Phase 3. |

## Closed in the tool refinements (3 December 2026)

- R2: metre dimensions ("33.00") and written room areas ("33.0 m²") now set the scale, cross-checked against each other.
- R3 (PDF part): turned text in PDFs gets the right box, so a name written up a narrow passage lands in it.
- Title blocks and big lettering no longer turn into walls with doors between the letters.
- E2 (lines and zones): roads, paths, walls, fences, hedges and planting zones have drag handles.

## Closed in Phase 0

- Pixel-based model → metres, v3 with v2 migration (P0.2).
- Whole-model snapshot undo → labelled diffs (P0.3).
- Autosave silently skipped above 4.5 MB → IndexedDB with a visible warning (P0.4).
- Blank 3D view after a graphics reset → recovered (P0.4).
- Duplicated point-in-room and wall-bounds helpers → `geometry.ts` (P0.4).
