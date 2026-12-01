/**
 * Reading the text on a plan, on the device.
 * Tesseract (LSTM) runs in a Web Worker; the engine and English data are served by this site
 * from /ocr (see scripts/copy-ocr.mjs) and loaded only the first time a plan needs reading.
 */

export interface TextBox {
  text: string
  x0: number
  y0: number
  x1: number
  y1: number
  conf: number
}

type TWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>
let workerPromise: Promise<TWorker> | null = null

function getWorker(onProgress?: (p: number) => void) {
  if (workerPromise) return workerPromise
  // relative to the page, so it works at a site root (Vercel) and inside the claude.ai preview
  const base = new URL('ocr/', location.href).href
  workerPromise = import('tesseract.js').then(async (T) => {
    // ocr/worker.js answers the request for eng.traineddata from base64 text (served by every host)
    const w = await T.createWorker('eng', T.OEM.LSTM_ONLY, {
      workerPath: `${base}worker.js`,
      corePath: base,
      langPath: base.replace(/\/$/, ''),
      gzip: false,
      workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => {
        if (m.status === 'recognizing text') onProgress?.(m.progress)
      },
    })
    // plans have scattered labels, not paragraphs
    await w.setParameters({ tessedit_pageseg_mode: T.PSM.SPARSE_TEXT, preserve_interword_spaces: '1' })
    return w
  })
  workerPromise.catch(() => { workerPromise = null })
  return workerPromise
}

/** Lines of text with their boxes, in the image's own pixels. Gives up after `timeoutMs`. */
export function readText(src: HTMLCanvasElement | HTMLImageElement, onProgress?: (p: number) => void, timeoutMs = 90_000): Promise<TextBox[]> {
  return Promise.race([
    readTextInner(src, onProgress),
    new Promise<never>((_, rej) => setTimeout(() => { workerPromise = null; rej(new Error('Text recognition took too long')) }, timeoutMs)),
  ])
}

async function readTextInner(src: HTMLCanvasElement | HTMLImageElement, onProgress?: (p: number) => void): Promise<TextBox[]> {
  const sw = 'naturalWidth' in src ? src.naturalWidth : src.width
  const sh = 'naturalHeight' in src ? src.naturalHeight : src.height
  // small images read badly: work at 2000–3000 px on the long side
  const k = Math.max(1, Math.min(2, 2400 / Math.max(sw, sh)))
  const c = document.createElement('canvas')
  c.width = Math.round(sw * k)
  c.height = Math.round(sh * k)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(src, 0, 0, c.width, c.height)
  const w = await getWorker(onProgress)
  const { data } = await w.recognize(c, {}, { blocks: true, text: false })
  const out: TextBox[] = []
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        // split a line where words are far apart (two labels on one row)
        let cur: typeof l.words = []
        const flush = () => {
          const words = cur.filter((x) => x.text.trim())
          if (!words.length) return
          const text = words.map((x) => x.text).join(' ').trim()
          const conf = words.reduce((a, x) => a + x.confidence, 0) / words.length
          out.push({
            text,
            x0: Math.min(...words.map((x) => x.bbox.x0)) / k,
            y0: Math.min(...words.map((x) => x.bbox.y0)) / k,
            x1: Math.max(...words.map((x) => x.bbox.x1)) / k,
            y1: Math.max(...words.map((x) => x.bbox.y1)) / k,
            conf,
          })
        }
        for (const word of l.words) {
          const prev = cur[cur.length - 1]
          const hgt = Math.max(4, word.bbox.y1 - word.bbox.y0)
          if (prev && word.bbox.x0 - prev.bbox.x1 > hgt * 2.2) { flush(); cur = [] }
          cur.push(word)
        }
        flush()
      }
  return out.filter((t) => t.conf > 45 && /[A-Za-z0-9]/.test(t.text))
}
