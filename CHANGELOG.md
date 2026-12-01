# Changelog

All notable changes to Ramani 3D. Newest first. Dates are when the change was committed.
Known problems that are not yet fixed live in `docs/OUTSTANDING_ISSUES.md`.

## Unreleased — Phase 0: Stabilise (1 December 2026)

Foundations for the 3D editor. Nothing a person relies on was removed; saved projects and autosaves from before keep opening.

### Added
- **Autosave survives large drawings.** Autosave now uses the browser's IndexedDB instead of localStorage, so plans with drawings over about 4.5 MB are saved too. It saves on every edit. (P0.4)
- **A notice when autosave can't save** (private browsing, storage off, disk full). It stays on screen until a save works, and offers "Save a copy". Previously large saves were skipped silently. (P0.4)
- **Recovery when the browser resets 3D graphics.** The 3D view says it's paused, comes back by itself, and offers "Restart 3D view" if it doesn't. (P0.4)
- **Undo and redo say what they did**, for example "Undone: draw wall" or "Redone: set scale". (P0.3)
- Unit tests (Vitest, 42 tests), ESLint, and `npm run check` (type check, lint, tests). (P0.1–P0.4)
- The e2e regression now covers v2 files, v2 autosaves, scale in metres, IndexedDB, an 8 MB drawing, refused storage and context loss (33 checks). (P0.2–P0.4)

### Changed
- **Projects are stored in metres** (file format v3). The drawing becomes an underlay with a metres-per-pixel scale; walls, openings and labels are in metres. The format has room for several levels and stored objects. Setting the scale keeps the walls on the drawing. (P0.2)
- Saved files are `{ app: "ramani3d", v: 3, project }`. **v2 files still open** and are converted on the way in. (P0.2)
- Undo history keeps only what each edit changed (about 200 bytes for a wall) instead of a full copy, and holds 200 steps instead of 100. (P0.3)
- The project lives in one store (Zustand); the app reads and writes it only through that store. (P0.3)
- Shared plan geometry (lengths, projection, pieces between openings, bounds, which room a point is in) lives in one module, `geometry.ts`. (P0.4)
- Closing the 3D view now frees its canvas, listeners and observers. (P0.4)

### Migration
- Old localStorage autosaves (`ramani3d.v3`, and `ramani3d.v2` from before the metre model) are moved into IndexedDB the first time the app opens, then removed.

### Docs
- Product audit, technical architecture, feature inventory, implementation roadmap and regression test plan in `docs/`, updated for the end of Phase 0; this changelog; `docs/OUTSTANDING_ISSUES.md`.

## Before Phase 0 (1 December 2026)

- **OCR on-device:** English language data ships as base64 text through a worker wrapper, works under the site's CSP and in the claude.ai artifact; 90 s limit. (`92dd6eb`)
- **Advanced wall, door and window tools:** wall thickness presets, door types (single, double, sliding, opening) and window types (casement, sliding, fixed, louvre) with sill and head heights, flip hinge and swing, drag-resize, move a wall with joined ends following, split by double-click. (`1c06640`)
- **Drawing tools:** snapping with guides, wall runs, the Room tool, ghost previews. (`99ebdd4`)
- **Labels read on the device** to name rooms; roof styles (none, flat, gable, hip, shed); basic furniture laid out per room; Claude reading switched off for now. (`eb399df`)
- **Detection:** long windows bridged, door swings recognised per drawing, loose wall pieces dropped. (`b8d463a`)
