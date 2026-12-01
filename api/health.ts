/** GET /api/health — tells the app whether Claude reading is configured. Never reveals the key. */
export function GET(): Response {
  return Response.json(
    { ok: true, ai: Boolean(process.env.ANTHROPIC_API_KEY) },
    { headers: { 'cache-control': 'no-store' } },
  )
}
