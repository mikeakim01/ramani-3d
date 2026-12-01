# Ramani 3D — Technical Architecture

**As of Phase 0 (commit `31a61e6`, 1 December 2026).** This describes what exists, not what is planned. Plans are in `IMPLEMENTATION_ROADMAP.md`; what changed is in `CHANGELOG.md`.

## 1. Stack

| Layer | Choice | Version |
|---|---|---|
| Language | TypeScript, strict (`noUnusedLocals`) | 5.7 |
| UI | **No framework yet.** Hand-built DOM in `main.ts`; the plan editor is SVG. Phase 1 adds a React shell around it | — |
| State | Zustand (vanilla store) holding the project and history | 5 |
| 3D | three.js, imperative scene (no React Three Fiber) | 0.170 |
| Build | Vite 6; `vite-plugin-singlefile` for the one-file claude.ai build | 6.4 |
| PDF | pdf.js, lazy-loaded; worker inlined as a Blob URL | 4.10.38 |
| Text recognition | tesseract.js (LSTM), self-hosted under `/ocr`, lazy-loaded | 6.0.1 |
| Zip | fflate (GLB export ships inside a zip) | 0.8.2 |
| Server | Two Vercel Node functions in `/api` (Web `Request`/`Response` handlers) | Node ≥ 20 |
| Hosting | Vercel, git-linked (`mikeakim01/ramani-3d`, `main` → production) | — |
| Tests | Vitest (unit), Playwright for Python (end-to-end) | 3 |
| Lint | ESLint 9 flat config + typescript-eslint | 8 |

There's no router, no server database and no accounts. Projects live in the browser (IndexedDB) and in files the person saves.

## 2. Module map (`src/`)

| File | Lines | Role |
|---|---|---|
| `model.ts` | 206 | **The canonical project (v3, metres).** `Project`, `Level`, `Underlay`, `SceneObject`; `fromPx`/`toPx` (the one boundary between drawing pixels and metres), `rescale`, `toFile`/`readProject` (reads v3 and migrates v2) |
| `store.ts` | 78 | Zustand store: the project, a revision counter, and history. `load`, `commit(label)`, `undo`, `redo` |
| `history.ts` | 69 | Structural diff/patch used by the store. Id-keyed arrays (walls, openings, labels, levels) diff item by item; the drawing is never copied |
| `storage.ts` | 94 | Autosave in IndexedDB; moves old localStorage autosaves across once |
| `geometry.ts` | 69 | Shared plan geometry: `len`, `dirOf`, `pointAt`, `projectOnSeg`, `solidPieces`, `wallBounds`, `inRoom`, `roomAt` |
| `types.ts` | 135 | Plan element types (`Wall`, `Opening`, `RoomLabel`, `Room`), the legacy pixel project (`PlanPx`), defaults, door/window types, `styleOf()` |
| `main.ts` | 1012 | **Orchestrator.** The 8-step flow, side panels and inspector, upload, studio controls, keyboard, help, footer status, autosave notices. Reads and writes the project only through the store |
| `io.ts` | 146 | File loading: images (max 2400 px), PDF page 1 plus its text layer; downscaling; downloads |
| `detect.ts` | 479 | Wall detection from ink (pixels). Otsu threshold → distance transform → wall mask → runs → collinear joins across gaps (window if lines cross; door if a swing is drawn) → extend to walls → drop loose groups |
| `learn.ts` | 47 | Runs detection at 5 sensitivities, scores each, keeps every variant |
| `ocr.ts` | 94 | Tesseract worker (`ocr/worker.js` wrapper serves the English data from base64 text); line boxes in image pixels; 90 s limit |
| `labels.ts` | 124 | Text → room labels (English and Swahili words → room type); scale from the overall mm dimension or "A × B m" room sizes |
| `match.ts` | 222 | Scores a reading against the drawing: ink recall/precision, named rooms closed, walls joined. Overlay images for the (dormant) Claude checks |
| `pipeline.ts` | 360 | Plan → model, in pixels. Pixel reading → labels → check (and Claude read plus 2 checks when enabled) → best reading → entrance |
| `rooms.ts` | 202 | Rooms by flood fill on a grid over the walls (derived; works on a `RoomPlan` in any unit); exterior doors; open-plan naming. Named rooms get stable ids (`room-<labelId>`) |
| `editor.ts` | 844 | 2D plan editor: SVG overlay in metres over the drawing. Tools, snapping and guides, wall runs, trace, room rectangle, openings with resize, move/split, pan/zoom/pinch. Every edit is reported with a label |
| `viewer.ts` | 894 | 3D studio. Walls with openings, door/window types, floors, entrance, labels, roof, furniture. Orbit, walk with collision, snapshot, GLB export, WebGL context-loss recovery |
| `roof.ts` | 183 | Building footprint as rectangles; flat/gable/hip/shed roof geometry |
| `loader.ts` | 175 | Full-screen build screen (minimum 20 s, live readings) |
| `ai.ts` | 206 | Claude adapters (claude.ai `sample` capability, or `/api/read-plan`). **Off** via `config.ts` |
| `config.ts` | 6 | Feature flags (`CLAUDE_ENABLED = false`) |
| `sample.ts` | 163 | Draws the demo house plan |
| `status.ts` | 192 | `/status` page checks |
| `env/model.ts` | The surroundings' data (`project.environment`): terrain heightfield and ground paint (base64 grids), objects, lines, planting zones, neighbours (max 3); terrain shaping that keeps the building's ground at 0; neighbour placement and overlap checks. No three.js |
| `env/catalog.ts` | Asset library metadata: name, tab, group, size, materials, licence, `file` (for a future GLB) |
| `env/builders.ts` | Trees, plants, outdoor objects, lights and neighbour houses as cached, merged parts (one geometry per material); tree LOD |
| `env/people.ts` | Rigged, skinned people (17 bones) and their AnimationMixer clips |
| `env/terrain.ts` | Terrain mesh with a ground-atlas shader (soft-blended painted cells, distant fade); instanced grass |
| `env/atmosphere.ts` | Sky, sun, fog, exposure and lamp level per time of day |
| `env/scene.ts` | Builds and syncs the surroundings from the data, rebuilding only changed items; animates visible people; guides; export prep |
| `env/presets.ts` | Six presets in street axes (fit any building and entrance side); custom presets |
| `env/thumbs.ts` | Library thumbnails from an offscreen renderer |
| `env/ui/*.tsx` | Environment Studio panels (React, lazy-loaded) |
| `style.css` | 444 | All styles. Ferrari-inspired tokens, dark-first `light-dark()` colours |

`api/health.ts` reports whether the server is up (and, with `?deep=1`, whether the Anthropic key works). `api/read-plan.ts` is the Claude read/refine proxy, which is dormant.

## 3. Data model (v3, metres)

```ts
Project  { version: 3, name, units: 'm',
           underlay: Underlay, levels: Level[], active /* level id */,
           roof: { style }, entrance: { wallId, openingId } | null }
Underlay { image /* data URL */, w, h /* px */, mPerPx, note }
Level    { id, name, elevation, wallHeight /* m */,
           walls: Wall[], labels: RoomLabel[], objects: SceneObject[] }
Wall     { id, a: Pt, b: Pt /* m */, t /* m */, openings: Opening[] }
Opening  { id, kind: 'door'|'window', at /* m from a */, w /* m */,
           style?, hinge?, side?, sill? /* m */, head? /* m */ }
RoomLabel { id, p: Pt /* m */, name, type }
Room     // derived by findRooms(); never stored. Named rooms: id 'room-<labelId>'
```

- **Units:** everything stored is in **metres**. The drawing is an underlay: pixel *(x, y)* sits at *(x·mPerPx, y·mPerPx)*. Setting the scale (`rescale`) changes `mPerPx` and scales plan lengths by new/old, so the model still lines up with its drawing; heights don't change.
- **Pixels stay at the edges:** detection, OCR, labels and scoring run on drawing pixels (`PlanPx`), and `fromPx` converts the result once.
- **One level today.** The model holds `levels[]`, so multi-level work (Phase 2) needs no format change. `objects[]` is reserved for stored furniture (Phase 1).
- **Saved file:** `{ app: 'ramani3d', v: 3, project }` (`*.ramani.json`). `readProject` also opens v2 files (pixels plus `scale`) and converts them; `normalise()` fills missing fields.
- **Surroundings:** `environment?` holds `settings` (visible, preset, time, quality, toggles, main plot, street direction), `terrain` (centre, size, height grid, paint grid, base ground, shape), `objects` (asset, position, lift, rotation, per-axis scale, material, visibility, lock, animation, look), `lines`, `zones` and `neighbours` (slot, style, roof, colours, distance, shift, rotation, scale). Stable ids throughout. Optional: files without it are unchanged.
- **Autosave:** IndexedDB database `ramani3d`, store `autosave`, key `current` → `{ file, step, savedAt }`. Written on every commit. Older `localStorage` keys (`ramani3d.v3`, `ramani3d.v2`) are read once, moved across, and removed.

## 4. Data flow

```
File ─► io.loadPlanFile ─► { image, w, h, pdfText? }
                              │
                              ▼
   pipeline.runPipeline ─ learn (detect ×5) ─► walls
                        ─ labels (pdf text | ocr.readText) ─► labels, scale
                        ─ match.scoreCandidate (each reading) ─► best
                              │
                              ▼
                  PlanPx ──► fromPx ──► store.load(Project, metres)
                                              │
                                              ▼
                       store.project ──► rooms = findRooms(planOfLevel(level, underlay))
                         ▲      │
     editor edits in     │      ├──► Editor.setProject → SVG overlay (full re-render)
     place, then         │      ├──► Viewer.build → dispose + rebuild the whole scene
     store.commit(label) ┘      └──► storage.save (IndexedDB)
```

- **Change propagation:** every committed edit calls `refresh()`. That re-derives rooms, re-renders the SVG, and (in the studio) rebuilds the 3D scene. It's measured at 6–24 ms with software rendering for 14–19 walls.
- **History:** each commit diffs the project against the last snapshot and stores only the changed paths, forwards and backwards, with a label ("Draw wall", "Set scale"…). A wall edit is about 200 bytes. Capped at 200 changes. Undo and redo apply the patch in place and say what they did.

## 5. Rendering (viewer.ts)

- **Setup:** one `WebGLRenderer` (alpha), `RoomEnvironment` lighting and shadows.
- **Walls:** split into pieces around openings, with heads and sills. Geometries are merged per material, giving 13 geometries and about 50–85 draw calls for a house.
- **Door and window types:** door leaves, sliding panels, louvre blades, sashes and mullions.
- **Furniture:** boxes laid out per zone. The layout avoids door swings and windows and mirrors or slides to fit.
- **Roofs:** built by `roof.ts`.
- **Walk mode:** WASD and a touch pad, with collision against solid wall pieces.
- **Context loss:** if the GPU context is lost the person is told; on restore the environment map is rebuilt and the model redrawn. If it isn't restored within 4 s, a "Restart 3D view" action disposes the viewer and builds a new one.
- **Not yet:** quality profiles; camera presets beyond orbit/walk; 3D selection (Phase 1).

## 6. Security and privacy

- **CSP (`vercel.json`):**
  - `default-src 'self'`; scripts `'self' 'wasm-unsafe-eval'`; workers `'self' blob:`.
  - `connect-src 'self' data: blob:` (no third-party calls).
  - Fonts only from Google Fonts.
  - Also HSTS, `frame-ancestors 'none'`, nosniff and a Permissions-Policy.
- **Plans never leave the device:** detection and OCR run in the browser, and the OCR files are self-hosted.
- **Secrets:** `ANTHROPIC_API_KEY` exists only in Vercel env, and is read server-side and trimmed. The client never sees it.
- **The `/api/read-plan` guards:**
  - Accepts same-origin requests only.
  - Validates the body type and size.
  - Rate-limits per IP, in memory per instance.
  - Times out after 280 s.

  It's currently unused.

## 7. Build and deploy

- `npm run build` runs these steps:
  1. Type-check the app and the API.
  2. Copy the OCR files.
  3. `vite build` (multi-page: `index.html`, `status.html`), output to `dist/`.
- `npm run build:single` makes one HTML file plus `ocr/` for the claude.ai artifact, output to `dist-single/`.
- **Vercel:**
  - Framework `vite`, functions `maxDuration` 300 s, `cleanUrls`.
  - **Caching:** immutable for `/assets/*`, 30 days for `/ocr/*`, revalidate for `/`.
- **Environment variables:** all optional; without them the app works fully on-device.

  | Variable | Purpose |
  |---|---|
  | `ANTHROPIC_API_KEY` | Claude reading |
  | `ANTHROPIC_MODEL` | Model to use |
  | `RATE_LIMIT_PER_10MIN` | Per-IP rate limit |
  | `ALLOWED_ORIGINS` | Extra allowed origins |

## 8. Testing

- `npm run check` runs the type check (app and API), ESLint and the unit tests.
- **Unit (Vitest, `src/__tests__/`):** 42 tests: labels, rooms, model and migration, history and store, autosave (via `fake-indexeddb`), geometry.
- **End-to-end:** `tests/e2e/regression.py` (Playwright for Python, real CSP headers) with 33 checks over the whole journey. Last run: 32 of 33 (see `REGRESSION_TEST_PLAN.md`).

## 9. Known structural problems (ranked)

1. **`main.ts`** (about 1,000 lines) still mixes flow, panels and studio controls. The project now lives in one store, but the UI around it is hand-built DOM. Phase 1 replaces the shell with React.
2. **Whole-scene rebuilds** on every change. Fine at house size (6–24 ms); Phase 1 adds selective regeneration.
3. **Rooms are derived, not stored.** Named rooms have stable ids; unnamed ones are still positional. Furniture and materials aren't stored yet (`objects[]` is ready for them).
4. **Detection works in pixels** and is tuned for clean CAD exports; scans remain weak (see the outstanding issues).
