# Ramani 3D — Product Audit

**Audited:** 1 December 2026, at commit `92dd6eb` (production: https://ramani-3d.vercel.app)
**Method:** code read of every source file, plus an automated end-to-end run of every existing feature against the production build with the site's own security headers applied (`tests/e2e/regression.py`: 25 of 26 checks pass), plus manual runs on a real client plan (A-101 ground floor, PDF).

The brief asks for an audit before any change. This document says what the product is, what works (verified), what doesn't, and what stands between it and the professional 3D editor in the brief.

---

## 1. What the product is today

A browser-only **floor plan → 3D model** tool with a guided flow:

1. **Upload:** PDF (page 1), PNG, JPG or WebP; a demo house; or a saved project file.
2. **Build screen:** runs for at least 20 s. It does three things:
   - Reads the walls, doors and windows from the drawing's ink.
   - Reads the labels (from the PDF text layer, or on-device text recognition) to name rooms and set the scale.
   - Checks every wall reading against the labels and keeps the best.
3. **Reveal:** a furnished 3D model, with:
   - Orbit and walk-through modes, plus 5 roof styles.
   - Exports: PNG snapshot, GLB (zipped) and project JSON.
4. **Edit plan:** a 2D step-by-step editor (scale → walls → doors and windows → rooms → entrance) with these tools:
   - Wall drawing, trace, room rectangles and snapping.
   - Door and window types with resize.
   - Undo/redo and autosave.

Everything runs on the user's device. Plans are never uploaded. Claude plan reading exists in `/api` but is **switched off** (`CLAUDE_ENABLED = false`).

## 2. Verified status (summary)

| Area | Status | Evidence |
|---|---|---|
| Upload PDF / PNG | ✅ Works | Automated: demo plan as PDF and PNG → 14 walls, 6 rooms, no errors |
| Upload messy scan (JPG) | ⚠️ Degrades | Automated: 64 walls (stray strokes read as walls), 0 labels: **the one failing check** |
| Real CAD PDF (A-101) | ✅ Works | Manual run: 19 walls, 10 doors, 14 windows, 13 room names by OCR; scale from the 14.00 m dimension within 0.1% |
| Scale calibration (measure tool) | ✅ Works | Automated: 700 px = 14 m → 0.02000 m/px |
| Wall draw / undo / redo / trace | ✅ Works | Automated |
| Door and window placement | ✅ Works | Automated |
| Room naming | ✅ Works | Automated |
| Entrance candidates | ✅ Works | Automated |
| 3D build, roofs, walk mode | ✅ Works | Automated (walk on/off, collision solids present, 5 roof styles without errors) |
| Snapshot PNG | ✅ Works | Automated: valid PNG |
| GLB export | ✅ Works | Automated: zip holds a valid `glTF` binary |
| Save / reopen project JSON | ✅ Works | Automated: reopened with the same walls |
| Autosave + resume | ✅ Works | Automated: edits survive a reload |
| Phone layout | ✅ Works | Automated: no sideways scroll; 3D checked by screenshot earlier the same day |
| Status page | ✅ Works | Automated |
| Claude reading | ⏸ Off | Disabled by flag; server path untested against the real API (key check failed before it was switched off) |
| claude.ai artifact copy | ❓ Unverified | Published; could not be checked in the real viewer from this session |
| Touch gestures (pinch, pan) | ❓ Unverified | Code exists; not exercised by tests |

## 3. Strengths to keep

- **Privacy by design.** Plan processing and text recognition both run in the browser, and nothing is uploaded. The CSP is strict (`connect-src 'self'`), and the text-recognition engine is self-hosted.
- **The plan-reading pipeline works on real CAD output.** That includes:
  - Long windows.
  - Learning whether the drawing shows door swings.
  - Dropping loose wall pieces.
  - Reading names and scale from the labels.
  - Choosing the best reading by score.
- **Small and fast.**
  - **Download:** 52 KB of app code and 136 KB of three.js (gzipped). The PDF reader and the text recognition load only when needed.
  - **Rebuild:** a full 3D rebuild takes 6–24 ms with software rendering.
  - **Memory:** geometry and texture counts stay flat across rebuilds, so there's no leak.
- **Guided flow:** beginners get a working model without touching the editor.

## 4. Gaps against the brief

| Brief asks for | Today |
|---|---|
| 3D-first editor; select and transform objects in 3D | 3D is **view-only**. All editing happens in the 2D plan editor. |
| One canonical model in **metres** | The model is in **plan-image pixels** plus a `scale` (m/px). Rooms are derived, not stored. |
| Levels, floors, ceilings, stairs, columns, beams | Single level only. Floor slab and ceiling aren't modelled; there are no stairs, columns or beams. |
| Furniture as objects (place, move, rotate, persist) | Furniture is **generated** on every rebuild from room type. It isn't stored, selectable or movable. |
| Materials per surface | Fixed materials by room type. No material model. |
| Workspace modes (2D, 3D, interior, exterior, render, walkthrough) | Two areas: the step editor (2D) and the studio (3D orbit and walk). |
| Multi-select, group, lock, hide, duplicate | Single selection in 2D only. |
| Tests: unit, integration, e2e | **No unit tests, no lint.** One e2e regression script (added by this audit). |
| Technical drawings, schedules, BOQ, PDF export | None. |
| Projects dashboard, versions, cloud | One autosave slot in localStorage plus manual JSON files. |
| AI adapter with approve-before-apply | Claude path exists but is off. It writes straight into the model with no preview or approval step. |

## 5. Technical debt and risks

1. **`main.ts` is a 963-line orchestrator.** It mixes state, step flow, panels, persistence, keyboard handling and studio controls. Every new feature lands there. This is the first thing to break up.
2. **Pixel-based model.** All geometry depends on `scale`, so changing the scale changes every real-world size. Metres as the source of truth needs a model version 3 with a migration from version 2.
3. **Derived, unstored rooms.** Room identity changes on every edit (IDs are regenerated by flood fill), so nothing can safely reference a room.
4. **Undo = whole-model JSON snapshots** (up to 100). This works today but won't scale to a large model with furniture and materials. Command-based undo is needed.
5. **localStorage autosave with an embedded image.** Saves are silently skipped above about 4.5 MB, so large plans lose autosave without warning. IndexedDB is needed.
6. **WebGL context loss isn't handled.** The view goes blank if the GPU resets.
7. **Duplicated logic:**
   - Wall rasterising exists separately in `match.ts`, `roof.ts` (footprint) and `rooms.ts` (grid).
   - "Point in room" exists in `match.ts`, `viewer.ts`, `rooms.ts` and `pipeline.ts`.
   - The Claude prompts exist twice (`ai.ts` sample path and `api/read-plan.ts`).
8. **Dormant code:** the Claude sample path (`ai.ts`) and the `api/` functions. They're kept on purpose, but they need tests or removal before being switched back on.
9. **Label reading limits:**
   - Dimensions written in metres ("7.00") are ignored; only millimetre integers set the scale.
   - Rotated text isn't read.
   - The demo plan yielded 3 of 8 names.
10. **Messy scans:** stray thick strokes become walls (64 on the test scan). The scorer then prefers the cleanest candidate, but without Claude there's no clean alternative to fall back on.

## 6. Recommendation

Stabilise first (Phase 0), then build the 3D editor (Phase 1). Phase 0 covers:

- The canonical metre model with migration.
- A single store with command-based undo.
- Splitting `main.ts`.
- IndexedDB persistence.
- Context-loss handling.
- Unit tests and lint.

The 3D editor needs all of that underneath it, and doing it later means rewriting the editor twice. See `IMPLEMENTATION_ROADMAP.md`. The stack decision in section 2 of that file needs your call before coding starts.

---

## 7. Follow-up after Phase 0 (1 December 2026, commit `31a61e6`)

The findings above are kept as audited. Where the section 5 debts stand now:

| # | Debt | Now |
|---|---|---|
| 1 | `main.ts` orchestrator | **Open.** The project moved into a store, but the file grew to about 1,000 lines of UI. The React shell (Phase 1) replaces it. |
| 2 | Pixel-based model | **Closed (P0.2).** Model v3 in metres with the drawing as an underlay; v2 files and autosaves convert on open. |
| 3 | Unstable room identity | **Partly closed.** Named rooms keep the id `room-<labelId>` across edits; unnamed rooms are still positional. |
| 4 | Snapshot undo | **Closed (P0.3).** Labelled diffs in a Zustand store, 200 deep, never copying the drawing. |
| 5 | localStorage size cliff | **Closed (P0.4).** IndexedDB autosave on every commit; a refused save shows a lasting notice with "Save a copy". |
| 6 | WebGL context loss | **Closed (P0.4).** Reported, recovered, with a restart action as a fallback. |
| 7 | Duplicated logic | **Partly closed (P0.4).** Point-in-room and wall bounds now live once in `geometry.ts`. The three wall rasterisers stay separate because they serve different jobs (canvas mask for scoring, flood grid for rooms, 10 cm footprint for roofs). The duplicated Claude prompts remain while Claude is off. |
| 8 | Dormant Claude code | Unchanged (off). |
| 9–10 | Label limits; messy scans | Unchanged. Tracked in `OUTSTANDING_ISSUES.md`. |

Tests now: 42 unit tests, lint clean, e2e 32 of 33 with the scan-like JPG as the known failure.
