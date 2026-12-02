# Changelog

All notable changes to Ramani 3D. Newest first. Dates are when the change was committed.
Known problems that are not yet fixed live in `docs/OUTSTANDING_ISSUES.md`.

## Unreleased — Phones and touch screens (2 December 2026)

### Changed
- **Edit steps on phones** work like an app: the plan fills the screen and the step panel is a bottom sheet with a handle. Drag it to small, half or full height; tap the handle to switch between half and full; touching the plan while the sheet is full brings the plan back; picking a wall, door or room opens the sheet to show its details. Back and Next are always on screen. At full height the plan's toolbars step aside.
- **Landscape phones** put the plan beside a narrow scrolling panel, with a slimmer header.
- **3D view on phones**: a one-line title under the Edit plan and Environment buttons, full-width Orbit / Walk in, a scrolling row of options with a fade at its edge, Roof and Walls side by side, and Snapshot / 3D file / Save as an even row. The walk pad sits clear of the controls; on touch screens the keyboard walking hint is hidden. Landscape phones get one scrolling row.
- **Environment Studio on phones**: Done, Undo and Redo stay pinned while the top bar scrolls; the library is a bottom sheet (tucked, peek, open) that tucks itself away while you place, paint or draw, so you can tap the ground; a selection's details open as a sheet in its place. Bigger buttons, swatches and move handles on touch screens, and "tap" wording instead of "click" and "drag". Landscape phones get narrow side panels.
- **Start and help on touch screens**: "Choose your floor plan" and "Open files or photos" instead of drag-and-drop wording; help explains pinch, two-finger pan, tap and the walk pad instead of keyboard shortcuts, and opens as a full-height scrolling sheet on phones.
- The header's step row fades at its edges on phones instead of slicing the neighbouring steps.

### Added
- `tests/e2e/phone.py`: 29 checks at 390×844, 360×740 and 844×390 (touch) plus a desktop guard — no sideways scrolling, Back/Next always reachable, the sheet's drag states, every 3D control on screen, the walk pad, tap-to-place in the studio, details sheet, landscape layouts.

## Environment Studio (2 December 2026)

The building can now be shown in a living neighbourhood. Everything here is stored apart from the building and never changes it; older project files open as before (they simply have no surroundings until you open the Environment Studio).

### Added
- **Environment Studio** (the red *Environment* button in the 3D view). Left: an asset library with categories, search, rendered thumbnails, click-to-place and drag-and-drop. Centre: the model with its surroundings; click to select, then move, rotate and resize with handles. Right: properties of the selection. Undo/redo, Delete, Ctrl+D (duplicate), M/R/S (move/rotate/resize).
- **3D people**: man, woman, older man, boy, girl; slim/average/broad builds; casual, smart, sport, dress and kitenge outfits; skin, clothing and hair colours. Rigged and skinned, with animations played by three.js' AnimationMixer: standing, idle, walking (paces back and forth), sitting, relaxing, talking, waving; adjustable speed. People stand on the ground (or the floor indoors) and stay 85–115 % of their natural height.
- **Landscaping**: palms, coconut palm, mango, acacia, flame tree, cypress, Japanese maple, orange tree, banana; shrubs, clipped balls, hedges, bougainvillea, flowers, flower beds, agave, bird of paradise, ornamental grass, bamboo, potted plants; benches, table set with umbrella, sun loungers, pergola, fountain, swimming pool, decorative stones, raised planter; bollard lights, lamp posts, tree uplights, stone lantern. Materials can be changed per object.
- **Grass and ground painting**: five grass types and seven ground surfaces (soil, gravel, sand, concrete, paving, stepping stones, murram), painted with a brush or used as the base. Grass is drawn as instanced tufts with a light wind sway.
- **Planting zones**: drag two corners; the zone is filled with a plant at a chosen spacing, drawn as instances.
- **Terrain**: flat, sloped (fall % and direction) or raised plot, plus raise/lower/smooth/flatten brushes and a 1 m grid. The ground under the building always stays level with its floor.
- **Roads, driveways, paths, boundary walls, fences and hedges**, drawn point to point.
- **Neighbouring houses**: up to three (left, right, behind), in modern, villa, traditional and bungalow styles, with roof style, colours, distance, slide, rotation and size. They are placed outside the main plot, never on the building; overlaps are flagged.
- **Presets**: Tropical (the default), Mediterranean, Japanese, Suburban, Contemporary luxury and Minimalist, each a complete editable layout fitted to the building and the side the entrance faces. Reset, and save your own layout as a preset.
- **Lighting**: morning, midday, afternoon, sunset and night, with a sky, sun and shadows; lamps glow at dusk and the nearest ones light the ground at night.
- **Quality**: Low / Medium / High, plus switches for dense grass, animated people and the sky. People out of view, or more than 80 m away, are not animated.
- **Surroundings on/off** in the 3D view, to compare the building with and without them.
- Walk-through follows the terrain and can't pass through neighbours, boundary walls, fences, hedges or tree trunks.
- The **3D file (GLB)** includes the surroundings when they are showing (people in their current pose; terrain in its base colour).
- Tests: 12 unit tests for the environment model (54 in all) and a 39-check browser suite, `tests/e2e/environment.py`.

### Changed
- React (19) is used for the Environment Studio panels, loaded only when the studio opens (about 80 KB gzipped). This is the first piece of the React shell planned for Phase 1.
- The main app bundle grew from about 52 KB to 85 KB gzipped (the surroundings' 3D code).

## Phase 0: Stabilise (1 December 2026)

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
