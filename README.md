# Ramani 3D

Turn a floor plan into a 3D model you can walk through.

Upload a PDF, PNG or JPG floor plan. Ramani 3D reads it, checks its own reading against your drawing, and reveals the finished 3D model:

1. **Pixel reading.** The in-browser wall finder reads walls, doors and windows straight from the drawing's ink.
2. **Claude reads the plan.** On the server, Claude turns the image into a structured plan: walls with their doors and windows, room names, a dimension for the scale, and the main entrance.
3. **Checks 2 and 3: compare and correct.** The best reading so far is drawn over the plan, with the wall ink it missed in yellow and walls with nothing under them in magenta. Claude looks at that picture and returns a corrected plan. These checks are skipped once a reading matches 93% or better.
4. **Best reading wins.** Every reading is scored against the drawing, and the highest score is used to build the model.
   - Ink coverage, both ways, counts for 45% of the score.
   - Whether each named room is closed, with one room per name, counts for 30%.
   - Whether walls join other walls instead of floating loose counts for 25%.
5. **Reveal.** A full-screen build screen runs for at least 20 seconds, then opens onto the 3D model.
   - The model has orbit and walk-through modes, snapshot (PNG), GLB export and project save (JSON).
   - **Edit plan** opens the step-by-step checks for scale, walls, doors and windows, rooms and the entrance.

Without an Anthropic API key, only the pixel reading runs, and the rest works the same.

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

Plans are processed in the browser and are not uploaded or stored. When Claude reading is turned on and checked, a downscaled copy of the plan is sent to Anthropic through `/api/read-plan` up to 3 times, along with overlay pictures of the readings for the checks. Nothing is stored.
