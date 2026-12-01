# Ramani 3D — Outstanding Issues

Known problems and gaps that are not fixed yet. Updated at the end of each phase.
**Last updated:** 1 December 2026, end of Phase 0 (commit `31a61e6`).

Severity: **High** — wrong result a person will likely meet; **Medium** — wrong result in some plans, or a missing safeguard; **Low** — rough edge.

## Plan reading

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| R1 | **Scanned or photographed plans read badly.** Stray thick strokes (furniture, hatching, text) become walls, and no labels are read. | High | e2e check 30 fails: the scan-like JPG gives 64 walls, 0 labels. | Phase 3 (reading): stroke filtering, and the Claude path with approve-before-apply once re-enabled with consent. |
| R2 | Dimensions written in metres ("7.00") aren't used for the scale; only millimetre integers and "A × B m" room sizes are. | Medium | Demo plan scale falls back to the wall-thickness estimate. | Phase 3. |
| R3 | Rotated text (vertical dimensions, rotated room names) isn't read. | Medium | Code read (`labels.ts`, `ocr.ts`). | Phase 3. |
| R4 | OCR finds only some room names on raster plans (3 of 8 on the demo PNG). PDF text layers read fully (13 of 13 on A-101). | Medium | e2e "Upload PNG" detail: 3 labels. | Phase 3. |
| R5 | On A-101 the linen-cupboard door is missed. | Low | Manual run on the client PDF. | Phase 3. |

## Editing and model

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| M1 | 3D is view-only: no selection or editing in 3D. | High (brief's first priority) | — | Phase 1, steps 2–4. |
| M2 | Unnamed rooms have positional ids that change when walls change. Named rooms are stable (`room-<labelId>`). | Medium | `rooms.ts`. | Phase 1 (stored rooms, when something references them). |
| M3 | Furniture is generated on each rebuild, not stored, so it can't be moved or kept. `level.objects[]` exists but is empty. | Medium | `viewer.ts`. | Phase 1, step 4. |
| M4 | Every change rebuilds the whole 3D scene (6–24 ms on a house; will grow with furniture). | Low today | Measured in the audit. | Phase 1, step 6. |
| M5 | Only one autosave slot; no project list or versions. | Medium | `storage.ts`. | Phase 6 (projects dashboard). |
| M6 | `main.ts` is about 1,000 lines of hand-built UI. | Medium (maintainability) | — | Phase 1, step 1 (React shell). |

## Platform and verification

| # | Issue | Severity | Evidence | Planned |
|---|---|---|---|---|
| P1 | Claude reading is off (`CLAUDE_ENABLED = false`). It was never confirmed against the real API, writes straight into the model without approval, and its prompts are duplicated in `ai.ts` and `api/read-plan.ts`. Drawings must not be sent without explicit consent. | Medium | `config.ts`, audit §5. | Phase 3, with a consent step and approve-before-apply. |
| P2 | The claude.ai artifact build hasn't been checked in the real artifact viewer since the OCR change. | Low | Feature inventory F28. | Next artifact publish. |
| P3 | Pinch zoom, the walk touch pad and full screen are only checked by hand. | Low | Regression plan §2. | Add touch e2e checks in Phase 1. |
| P4 | No performance budget test; numbers are from one measurement. | Low | Regression plan §4 (N). | Phase 1. |
| P5 | The PDF reader chunk is about 500 KB gzipped (loaded only when a PDF is opened). | Low | Build output. | Watch; consider a lighter text-only path in Phase 3. |

## Closed in Phase 0

- Pixel-based model → metres, v3 with v2 migration (P0.2).
- Whole-model snapshot undo → labelled diffs (P0.3).
- Autosave silently skipped above 4.5 MB → IndexedDB with a visible warning (P0.4).
- Blank 3D view after a graphics reset → recovered (P0.4).
- Duplicated point-in-room and wall-bounds helpers → `geometry.ts` (P0.4).
