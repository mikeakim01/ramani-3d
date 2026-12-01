# Ramani 3D

Turn a floor plan into a 3D model you can walk through.

Upload a PDF, PNG or JPG floor plan. Ramani 3D reads the drawing first, then asks you to confirm each part before it builds anything:

1. **Upload**: the plan file, the demo house, or a saved project.
2. **Analyse**: detects the walls, openings and rooms in your browser.
3. **Scale**: confirm or measure a known dimension.
4. **Walls**: check, draw, move or delete walls.
5. **Doors & windows**: confirm each opening.
6. **Rooms**: name each room and set its type.
7. **Entrance**: choose the main door.
8. **3D model**: full-screen view with orbit and walk-through modes, snapshot (PNG), GLB export and project save (JSON).

Plan analysis runs entirely in the browser. Claude reading (room names, dimensions, rough walls) is optional and runs only if the server has an Anthropic API key.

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
| `ANTHROPIC_MODEL` | no | `claude-sonnet-5-5` | Model used to read plans |
| `RATE_LIMIT_PER_10MIN` | no | `12` | Requests per IP per 10 min (per instance) |
| `ALLOWED_ORIGINS` | no | – | Extra origins allowed to call the API, comma-separated |

3. Redeploy after you change environment variables.

Without a key the app works fully, but the Claude option is hidden and you name the rooms yourself in step 6.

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

Plans are processed in the browser and are not uploaded or stored. When Claude reading is turned on and checked, one downscaled image of the plan is sent to Anthropic through `/api/read-plan` for that request only.
