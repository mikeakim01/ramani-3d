# Ramani 3D

Turn a floor plan into a 3D model you can walk through.

Upload a PDF, PNG or JPG floor plan. Ramani 3D reads it on your device and reveals a furnished 3D model:

1. **Reading the walls.** Walls, doors and windows are read from the drawing's ink.
   - Long windows are bridged, whatever their length.
   - If the drawing shows door swings, only gaps with a swing become doors. Corridor and open-plan openings stay open.
   - Loose bits such as scale bars are dropped.
2. **Reading the labels.** Room names come from the PDF's text layer, or from on-device text recognition (Tesseract, served from `/ocr`). Names are recognised in English and Swahili and set each room's name and type.
   - **Scale:** read from the overall dimension or the "A × B m" room sizes.
3. **Checking.** Each wall reading is re-scored against the labels, and the best one is kept.
4. **Reveal.** A build screen runs for at least 20 seconds, then opens onto the 3D model.
   - **Viewing:** orbit or walk through, with roof styles (none, flat, gable, hip, shed) and furniture laid out around doors and windows.
   - **Saving:** snapshot (PNG), GLB export and project file (JSON).
   - **Fixing:** **Edit plan** opens the step-by-step checks, with these drawing tools:
     - **Walls:**
       - **Drawing:** drag, or click point to point. Walls snap to 15° steps (Shift for any angle) and to wall ends, points along walls and line-ups, with guides and live lengths.
       - **Thickness:** presets of 23, 15 and 11.5 cm.
       - **Trace (T):** click a drawn wall to add it at its drawn length and thickness, with its doors and windows.
       - **Room (R):** drag a rectangle to add a room.
       - **Editing:** drag a wall to move it (joined walls follow); double-click a wall to split it; type an exact length.
     - **Doors:**
       - **Types:** single, double, sliding or plain opening.
       - **Swing:** the swing is drawn on the plan; X flips the swing and Shift+X flips the hinge.
       - **Size:** width presets, drag the ends to resize, and set the head height.
     - **Windows:**
       - **Types:** casement, sliding, fixed or louvre.
       - **Size:** width presets, sill and head heights, and drag the ends to resize.
     - **3D:** every type is built to match in the 3D model.

Claude plan reading is switched off for now (`CLAUDE_ENABLED` in `src/config.ts`). The server code in `/api` is kept for when it's switched back on.

## Stack

Vite + TypeScript (no framework), three.js, pdf.js and fflate. One Vercel serverless function (`api/read-plan.ts`) proxies image reading to the Anthropic Messages API, so the API key never reaches the browser.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173
npm run typecheck    # app + api
npm run build        # production build → dist/
npm run build:single # one self-contained HTML file → dist-single/
```

The `/api` routes only run on Vercel. For local testing, run `vercel dev`.

## Deploy (Vercel)

1. Import the GitHub repo in Vercel. Settings come from `vercel.json`: framework Vite, build `npm run build`, output `dist`.
2. Optional, to enable Claude reading: go to **Project → Settings → Environment Variables** and add these server-side variables. Never prefix them with `VITE_`.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | for Claude reading | – | Anthropic API key |
| `ANTHROPIC_MODEL` | no | `claude-sonnet-5-5` | Model used to read and check plans |
| `RATE_LIMIT_PER_10MIN` | no | `12` | Requests per IP per 10 min, per instance. One plan uses up to 3. |
| `ALLOWED_ORIGINS` | no | – | Extra origins allowed to call the API, comma-separated |

3. Redeploy after you change environment variables.

Without a key the app still works, but the Claude option is hidden and only the pixel reading runs.

## Status page

Open **/status**, or use **System status** in the app's Help dialog. It checks live:

- **Service:**
  - Whether the app server responds, and how fast.
  - Whether the Anthropic key works and the model is available. It confirms this with a free metadata call, cached for 60 s.
  - Whether the plan-reading endpoint is deployed and accepts requests from the site. It sends an empty request, so no Claude call is made.
- **This browser:** 3D (WebGL), autosave, PDF reading, image upload, full screen and connection.
- **Version:** environment, commit, region and model.

The checks refresh every minute while the page is open. For outside monitoring, such as UptimeRobot or Better Stack, poll `GET /api/health` (expects `"ok": true`). `GET /api/health?deep=1` also returns `anthropic.key: "valid"`.

## Production safeguards

- **Security headers:** strict Content-Security-Policy, HSTS, `X-Frame-Options: DENY`, nosniff, Referrer-Policy, Permissions-Policy (see `vercel.json`).
- **Caching:** hashed assets are cached immutably; `index.html` always revalidates.
- **API protection:**
  - Rejects requests from other origins.
  - Validates the image type and size (4.4 MB cap).
  - Applies a per-IP rate limit.
  - Times out after 55 s.
  - Maps errors from Anthropic to friendly messages.
  - For a hard global limit, add a Vercel Firewall rate-limit rule on `/api/read-plan`.
- **Client:**
  - Uploads are limited to 40 MB and to PDF, PNG, JPG, WebP and GIF.
  - If WebGL is unavailable, the app says so instead of failing.
  - Global error notice.
  - Work autosaves to localStorage.
- **Bundle:** pdf.js (about 500 kB gzipped) loads only when a PDF is opened. three.js is split into its own cached chunk.

## Privacy

Plans are processed in the browser and are not uploaded or stored; the text recognition also runs on the device. If Claude reading is switched back on and checked, a downscaled copy of the plan is sent to Anthropic through `/api/read-plan` up to 3 times, along with overlay pictures of the readings for the checks. Nothing is stored.
