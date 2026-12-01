// Copies the OCR engine and English data into public/ocr so the site serves them itself
// (no CDN: keeps plans on-device and the Content-Security-Policy strict).
import { copyFileSync, mkdirSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const out = 'public/ocr'
mkdirSync(out, { recursive: true })
const core = dirname(require.resolve('tesseract.js-core/package.json'))
const tjs = dirname(require.resolve('tesseract.js/package.json'))
const data = dirname(require.resolve('@tesseract.js-data/eng/package.json'))
const files = [
  [join(tjs, 'dist/worker.min.js'), 'worker.min.js'],
  [join(core, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [join(core, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
]
for (const [from, to] of files) {
  if (!existsSync(from)) throw new Error(`missing ${from}`)
  copyFileSync(from, join(out, to))
}
// language data as base64 text: every host serves .txt (the claude.ai preview won't serve .gz)
const lang = join(data, '4.0.0_best_int/eng.traineddata.gz')
if (!existsSync(lang)) throw new Error(`missing ${lang}`)
writeFileSync(join(out, 'eng.traineddata.txt'), readFileSync(lang).toString('base64'))
rmSync(join(out, 'eng.traineddata.gz'), { force: true })
// a small worker in front of Tesseract's: answers its request for eng.traineddata from the base64 text
writeFileSync(join(out, 'worker.js'), `// Ramani 3D OCR worker: serves the English data from base64 text, then runs Tesseract's worker.
const realFetch = self.fetch.bind(self)
self.fetch = async (url, init) => {
  const u = String(url)
  if (/eng\\.traineddata(\\.gz)?$/.test(u)) {
    const r = await realFetch(u.replace(/eng\\.traineddata(\\.gz)?$/, 'eng.traineddata.txt'), init)
    if (!r.ok) return r
    const bin = atob((await r.text()).trim())
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return new Response(out, { status: 200 })
  }
  return realFetch(url, init)
}
importScripts('worker.min.js')
`)
console.log(`ocr: copied ${files.length} files and the English data to ${out}`)
