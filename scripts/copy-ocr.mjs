// Copies the OCR engine and English data into public/ocr so the site serves them itself
// (no CDN: keeps plans on-device and the Content-Security-Policy strict).
import { copyFileSync, mkdirSync, existsSync } from 'node:fs'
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
  [join(data, '4.0.0_best_int/eng.traineddata.gz'), 'eng.traineddata.gz'],
]
for (const [from, to] of files) {
  if (!existsSync(from)) throw new Error(`missing ${from}`)
  copyFileSync(from, join(out, to))
}
console.log(`ocr: copied ${files.length} files to ${out}`)
