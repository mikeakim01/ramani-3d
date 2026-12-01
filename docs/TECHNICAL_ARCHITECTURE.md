# Ramani 3D — Technical Architecture

**As of commit `92dd6eb` (1 December 2026).** This describes what exists, not what is planned. Plans are in `IMPLEMENTATION_ROADMAP.md`.

## 1. Stack

| Layer | Choice | Version |
|---|---|---|
| Language | TypeScript, strict (`noUnusedLocals`) | 5.7 |
| UI | **No framework.** Hand-built DOM in `main.ts`; the plan editor is SVG | — |
| 3D | three.js, imperative scene (no React Three Fiber) | 0.170 |
| Build | Vite 6; `vite-plugin-singlefile` for the one-file claude.ai build | 6.4 |
| PDF | pdf.js, lazy-loaded; worker inlined as a Blob URL | 4.10.38 |
| Text recognition | tesseract.js (LSTM), self-hosted under `/ocr`, lazy-loaded | 6.0.1 |
| Zip | fflate (GLB export ships inside a zip) | 0.8.2 |
| Server | Two Vercel Node functions in `/api` (Web `Request`/`Response` handlers) | Node ≥ 20 |
| Hosting | Vercel, git-linked (`mikeakim01/ramani-3d`, `main` → production) | — |

There's no state library, no router, no database, no accounts and no test runner.

## 2. Module map (`src/`)

| File | Lines | Role |
|---|---|---|
| `types.ts` | 147 | The plan model (`Project`, `Wall`, `Opening`, `RoomLabel`, `Room`), defaults, door/window types, `styleOf()` (defaults for older projects), geometry helpers |
| `main.ts` | 963 | **Orchestrator.** App state, the 8-step flow, side panels and inspector, history (undo/redo), persistence, upload, studio (3D) controls, keyboard, help, footer status |
| `io.ts` | 146 | File loading: images (max 2400 px), PDF page 1 plus its text layer; downscaling; downloads |
| `detect.ts` | 480 | Wall detection from ink. Steps: Otsu threshold → distance transform → wall mask → runs → collinear joins across gaps (window if lines cross; door if a swing is drawn) → extend to walls → drop loose groups |
| `learn.ts` | 47 | Runs detection at 5 sensitivities, scores each, and keeps every variant |
| `ocr.ts` | 94 | Tesseract worker (`ocr/worker.js` wrapper serves the English data from base64 text); line boxes in image pixels; 90 s limit |
| `labels.ts` | 123 | Text → room labels (English and Swahili words → room type); scale from the overall mm dimension or "A × B m" room sizes |
| `match.ts` | 235 | Scores a reading against the drawing: ink recall/precision, named rooms closed, walls joined. Also draws overlay images for the (dormant) Claude checks |
| `pipeline.ts` | 360 | Plan → model. Pixel reading → labels → check (and Claude read plus 2 checks when enabled) → best reading → entrance |
| `rooms.ts` | 177 | Rooms by flood fill on a grid (derived); exterior doors (entrance candidates); open-plan naming |
| `editor.ts` | 825 | 2D plan editor (SVG overlay on the image). Tools, snapping and guides, wall runs, trace, room rectangle, openings with resize, move/split, pan/zoom/pinch |
| `viewer.ts` | 852 | 3D studio. Builds walls with openings, door/window types, floors, entrance, labels, roof and furniture. Also: orbit, walk with collision, snapshot, GLB export |
| `roof.ts` | 183 | Building footprint as rectangles (largest-rectangle decomposition); flat/gable/hip/shed roof geometry |
| `loader.ts` | 176 | The full-screen build screen (minimum 20 s, live readings) |
| `ai.ts` | 206 | Claude adapters: claude.ai `sample` capability, or the server `/api/read-plan`. **Off** via `config.ts` |
| `config.ts` | 7 | Feature flags (`CLAUDE_ENABLED = false`) |
| `sample.ts` | 163 | Draws the demo house plan |
| `status.ts` | 192 | `/status` page checks |
| `style.css` | 437 | All styles. Ferrari-inspired tokens, dark-first `light-dark()` colours |

`api/health.ts` reports whether the server is up (and, with `?deep=1`, whether the Anthropic key works). `api/read-plan.ts` is the Claude read/refine proxy, which is dormant.

## 3. Data model (today)

```ts
Project {
  name, image (data URL), imgW, imgH,
  scale /* metres per pixel */, scaleNote,
  walls: Wall[], labels: RoomLabel[], wallHeight /* m */,
  entrance: { wallId, openingId } | null
}
Wall    { id, a: Pt, b: Pt /* px */, t /* px */, openings: Opening[] }
Opening { id, kind: 'door'|'window', at /* px from a */, w /* px */,
          style?, hinge?, side?, sill? /* m */, head? /* m */ }
RoomLabel { id, p: Pt /* px */, name, type }
Room    // derived by findRooms(); never stored; ids are positional (r0, r1…)
```

- **Units:** geometry is in **plan pixels**. Real sizes come from `scale`. Heights (`wallHeight`, `sill`, `head`) are already in metres.
- **IDs:** walls, openings and labels have stable random IDs (`uid()`). Rooms don't.
- **Furniture, materials, roofs:** not in the model. Furniture is generated per build from room types; the roof style is a viewer option.
- **Saved file:** `{ app: 'ramani3d', v: 2, project }` (`*.ramani.json`).
- **Autosave:** `localStorage['ramani3d.v2'] = { project, step }`, skipped silently above about 4.5 MB.
- **Backward compatibility:** opening fields added later (`style`, `hinge`, `side`, `sill`, `head`) are optional. `styleOf()` supplies defaults, so older v2 files still open.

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
                       Project (main.ts) ──► rooms = findRooms(project)
                         ▲      │
            editor edits │      ├──► Editor.setProject → SVG overlay (full re-render)
           commit/undo ──┘      └──► Viewer.build → dispose + rebuild the whole scene
```

- **Change propagation:** every committed edit calls `refresh()`. That re-derives rooms, re-renders the SVG, and (in the studio) rebuilds the 3D scene. It's measured at 6–24 ms with software rendering for 14–19 walls.
- **History:** `past`/`future` stacks of whole-model JSON snapshots (excluding the image), capped at 100.

## 5. Rendering (viewer.ts)

- **Setup:** one `WebGLRenderer` (alpha), `RoomEnvironment` lighting and shadows.
- **Walls:** split into pieces around openings, with heads and sills. Geometries are merged per material, giving 13 geometries and about 50–85 draw calls for a house.
- **Door and window types:** door leaves, sliding panels, louvre blades, sashes and mullions.
- **Furniture:** boxes laid out per zone. The layout avoids door swings and windows and mirrors or slides to fit.
- **Roofs:** built by `roof.ts`.
- **Walk mode:** WASD and a touch pad, with collision against solid wall pieces.
- **Not handled:** WebGL context loss. There are no quality profiles and no camera presets beyond orbit/walk.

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

## 8. Testing (today)

- **Unit tests:** none. **Lint:** none. **Type check:** strict `tsc` in the build.
- **End-to-end:** `tests/e2e/regression.py` (Playwright for Python) with 26 checks over the whole journey. The last run passed 25 of 26 (see `REGRESSION_TEST_PLAN.md`).

## 9. Known structural problems (ranked)

1. **`main.ts`** mixes state, flow, UI and persistence. There's no store, so every feature edits module-level variables in one closure.
2. **No canonical metric model:** pixel coordinates; rooms are derived with unstable IDs; furniture and materials aren't in the model at all.
3. **Whole-scene rebuilds** and **whole-model snapshot undo.** Fine today; neither scales to multi-level plus real furniture assets.
4. **Duplicated geometry helpers** (wall rasterising, point-in-room) across `match.ts`, `roof.ts`, `rooms.ts` and `viewer.ts`.
5. **Persistence:** a single localStorage slot with a size cliff; no IndexedDB; no versioned migrations beyond optional fields.
