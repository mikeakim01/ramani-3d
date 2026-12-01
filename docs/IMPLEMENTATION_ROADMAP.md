# Ramani 3D — Implementation Roadmap

**Proposed on 1 December 2026, after the audit.** Nothing here has started. **Phase 0 and Phase 1 need your approval, including the stack decision in section 2.**

## 1. Principles

- Keep every ✅ feature in `FEATURE_INVENTORY.md` working; the regression run must stay green after each step.
- One canonical model and one store. 2D and 3D are views of it.
- Each phase ships in small commits, each one type-checked, linted, unit-tested, regression-tested, built and tried in a browser.
- No fake buttons: a control appears only when it works.

## 2. Stack decision (needs your call)

The brief prefers React + React Three Fiber + Zustand "where compatible". It also says not to migrate React or the 3D framework without written justification. Today there's **no UI framework at all**. The 3D view is imperative three.js; that same library is what React Three Fiber renders with.

| Option | What changes | For | Against |
|---|---|---|---|
| **A. Keep vanilla TypeScript.** Add a small typed store and a command bus. | No new framework. `main.ts` split into modules. | Smallest risk; no rewrite; nothing to learn | A CAD-style shell (toolbars, asset panel, inspector, layers, status bar) is a lot of hand-built DOM |
| **B. React for the shell, keep the three.js viewer imperative. Zustand store.** *(recommended)* | Panels, inspector, toolbars and dialogs in React. The viewer and editor stay as classes behind a typed API, mounted in React. | Panels get much easier to build and keep consistent; Zustand gives one source of truth; the proven viewer, editor and plan-reading code stay as they are | Adds React (about 45 KB gz) and Zustand (about 1 KB); the shell is rewritten once |
| **C. React + React Three Fiber + Drei (full)** | Viewer rewritten as React components | Matches the brief's preferred stack exactly; Drei has gizmos and helpers | Rewrites 850 working lines of viewer; highest regression risk; no evidence today that it's needed |

**Recommendation: B.** It gives a professional shell and one store, keeps the geometry and rendering that already works, and leaves the door open to React Three Fiber later.

## 3. Phase 0: Stabilise (before any editor work)

Goal: the foundations the 3D editor needs, with **no visible behaviour change**.

1. **Tests and lint.**
   - Vitest (dev dependency) for pure modules: geometry helpers, `rooms`, `labels`, `match`, serialisation, migrations.
   - ESLint with typescript-eslint.
   - Port `tests/e2e/regression.py` to `@playwright/test` if browsers can be installed in CI; otherwise keep the Python runner.
2. **Canonical model v3 (metres).**
   - Walls, openings and labels in metres. The plan image becomes a positioned underlay (origin plus metres per pixel).
   - Rooms stored with stable IDs and recomputed boundaries.
   - Adds `levels[]` (one level for now), `objects[]` (furniture), `materials`, and `roof` (style stored).
   - `migrate(v2) → v3`, unit-tested on v2 fixtures, so old `*.ramani.json` files and autosaves keep opening.
3. **Store and commands.**
   - One store (Zustand under option B; a small typed store under option A).
   - Every edit is a command with `do`/`undo`, so history stops storing whole-model snapshots.
   - The same keyboard shortcuts.
4. **Split `main.ts`** into flow, panels, persistence, studio and keyboard modules, all reading and writing the store.
5. **Persistence.**
   - IndexedDB for projects and the plan image, with a warning instead of a silent skip.
   - localStorage kept only as a pointer.
6. **Robustness.**
   - Handle WebGL context loss and restore.
   - Error boundary and notice for the viewer.
7. **De-duplicate geometry helpers** (wall raster, point-in-room) into one `geometry/` module.
8. **Docs.** Update the five documents, start `CHANGELOG.md`, and keep an outstanding-issues list.

**Done when:**
- The regression run is fully green.
- v2 files open unchanged.
- There are unit tests for the model, migration and commands.
- There's no visible change for users.

## 4. Phase 1: Professional 3D editor (the brief's first priority)

Delivered in this order, each step usable on its own:

1. **Workspace shell.**
   - Top bar: project name, save status, undo/redo, view mode, export.
   - Left tool rail.
   - Right inspector.
   - Bottom status bar: tool, selection, cursor in metres, units.

   The 3D viewport takes most of the screen; the guided flow stays for beginners.
2. **Selection in 3D.**
   - Click to select walls, openings, rooms and furniture: raycast with outlines.
   - The 2D and 3D views share the same selection.
   - Multi-select with Shift.
3. **Live wall editing.**
   - Edit length, height (per wall), thickness, position, material and level.
   - Each edit is validated, sent as a command, and regenerates only that wall and its neighbours.
4. **Furniture as objects.**
   - The auto-layout becomes stored objects.
   - Move, rotate and scale with a three.js `TransformControls` gizmo, with floor and wall snapping.
   - Duplicate, delete, lock, hide and rename.
5. **Workspace modes:** 2D plan, 3D model and walkthrough first. Interior, exterior and render follow in Phase 5.
6. **Selective regeneration:** only changed walls, rooms and objects are rebuilt, with geometry caching and disposal.

**Done when:** acceptance criteria A–K and M–O in the brief are met for walls, openings and furniture, and the regression run is green.

## 5. Later phases (scope only; to plan in detail when reached)

| Phase | Builds on | Notes from the audit |
|---|---|---|
| 2. Geometry engine | Phase 0 model | Proper wall joins (mitres or butt joints by thickness), slabs, ceilings, multi-level, stairs, columns and beams. Roof code (`roof.ts`) exists for 4 styles and gets moved and extended. |
| 3. Asset library | Phase 1 objects | GLB furniture, self-hosted so the CSP stays same-origin. Thumbnails, search, drag-to-place. Box furniture stays as the fallback. |
| 4. Materials | Phase 0 `materials` | PBR presets and per-surface assignment; texture uploads stay on-device. |
| 5. Lighting and render | Phase 1 | Day/night, sun, quality profiles, camera presets, high-resolution snapshot. |
| 6. Walkthrough | Existing walk mode | Camera height, bookmarks, presentation camera. |
| 7. AI architect | `ai.ts` adapter | Provider-agnostic. Suggests changes as commands, previewed and applied only on approval. Explicit consent before any drawing leaves the device. |
| 8. Documentation and export | Model v3 | Dimensioned plans, schedules, PDF sheets. GLB/glTF already exists. DXF/DWG/IFC only when real. |
| 9. Estimation / BOQ | Model v3 + materials | TZS default, editable rates, measured vs estimated clearly marked. |
| 10. Projects | IndexedDB | Dashboard, thumbnails, versions; cloud sync optional, never required. |

## 6. Risks

- **The metre migration (Phase 0.2)** touches every module. Mitigations: migration tests, plus keeping pixel helpers at the edges (detection still works in pixels and converts once).
- **Selective regeneration** brings back the stale-geometry bugs a full rebuild avoids. Keep a debug "full rebuild" switch and compare the two outputs in tests.
- **GLB assets** increase download size. Lazy-load per category with size budgets.
