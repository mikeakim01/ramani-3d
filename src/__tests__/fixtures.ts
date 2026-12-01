import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The demo house saved by the app before the metre model (file format v2). */
export function demoV2(): { app: string; v: number; project: Record<string, unknown> } {
  const path = fileURLToPath(new URL('../../tests/fixtures/demo-project-v2.ramani.json', import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8'))
}
