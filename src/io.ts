/** Loading plans (images and PDFs) and handing files back to the viewer. */

const MAX_SIDE = 2400

import type { TextBox } from './ocr'

export interface LoadedPlan {
  dataUrl: string
  w: number
  h: number
  name: string
  pages?: number
  /** text from a PDF's text layer (CAD exports usually have one), in image pixels */
  texts?: TextBox[]
}

export const MAX_UPLOAD_MB = 40

export async function loadPlanFile(file: File, page = 1): Promise<LoadedPlan> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`It is larger than ${MAX_UPLOAD_MB} MB — export a smaller PDF or image.`)
  const okType = /^image\/(png|jpe?g|webp|gif)$/i.test(file.type) || file.type === 'application/pdf' || /\.(pdf|png|jpe?g|webp|gif)$/i.test(file.name)
  if (!okType) throw new Error('Use a PDF, PNG, JPG or WebP file.')
  const name = file.name.replace(/\.[^.]+$/, '') || 'Plan'
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return { ...(await renderPdf(file, page)), name }
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, w, h)
    g.drawImage(img, 0, 0, w, h)
    const png = /png|gif|webp/i.test(file.type)
    return { dataUrl: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.92), w, h, name }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = () => rej(new Error('This image could not be opened.'))
    i.src = src
  })
}

async function renderPdf(file: File, page: number) {
  const pdfjs = await import('pdfjs-dist')
  const workerCode = (await import('pdfjs-dist/build/pdf.worker.min.mjs?raw')).default
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }))
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise
  const pg = await doc.getPage(Math.min(Math.max(1, page), doc.numPages))
  const base = pg.getViewport({ scale: 1 })
  const k = Math.min(4, MAX_SIDE / Math.max(base.width, base.height))
  const vp = pg.getViewport({ scale: k })
  const c = document.createElement('canvas')
  c.width = Math.round(vp.width)
  c.height = Math.round(vp.height)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  await pg.render({ canvasContext: g, viewport: vp }).promise
  // the text layer gives exact labels and dimensions when the PDF has one
  const texts: TextBox[] = []
  try {
    const tc = await pg.getTextContent()
    for (const it of tc.items) {
      if (!('str' in it) || !it.str.trim()) continue
      const [a, b, c2, d, e, f] = it.transform as number[]
      const fontH = Math.hypot(c2, d) || Math.hypot(a, b) || 8
      const len = it.width || fontH * it.str.length * 0.55
      // the run's direction and its "up", so turned text (a name written up a narrow passage) gets the right box
      const ax = a / (Math.hypot(a, b) || 1), ay = b / (Math.hypot(a, b) || 1)
      const ux = -ay, uy = ax
      const corners = [[e, f], [e + ax * len, f + ay * len], [e + ux * fontH, f + uy * fontH], [e + ax * len + ux * fontH, f + ay * len + uy * fontH]]
        .map(([x, y]) => vp.convertToViewportPoint(x, y))
      const xs = corners.map((q) => q[0]), ys = corners.map((q) => q[1])
      texts.push({ text: it.str.trim(), x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), conf: 100 })
    }
  } catch { /* no text layer */ }
  const pages = doc.numPages
  await doc.destroy()
  return { dataUrl: c.toDataURL('image/png'), w: c.width, h: c.height, pages, texts: mergeRuns(texts) }
}

export async function dataUrlToBlob(url: string, maxSide = 1600, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob> {
  const img = await loadImage(url)
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * k)
  c.height = Math.round(img.naturalHeight * k)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), type, 0.88))
}

type Downloads = { save: (r: { filename: string; data: Blob | string | ArrayBuffer | Uint8Array }) => Promise<unknown> }
let dlPromise: Promise<Downloads | null> | null = null
function getDownloads() {
  if (dlPromise) return dlPromise
  const host = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude
  dlPromise = host?.use ? host.use('downloads').then((d) => (d as Downloads) ?? null).catch(() => null) : Promise.resolve(null)
  return dlPromise
}

/** Save a file: through the Claude viewer's downloads capability when hosted there, else a normal download. */
export async function saveFile(filename: string, data: Blob): Promise<'saved' | 'declined' | 'failed'> {
  const dl = await getDownloads()
  if (dl) {
    try {
      await dl.save({ filename, data })
      return 'saved'
    } catch (e) {
      return (e as { code?: string })?.code === 'declined' ? 'declined' : 'failed'
    }
  }
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'saved'
}

/** PDF text often comes in fragments; join pieces on the same line that sit next to each other. */
function mergeRuns(t: TextBox[]): TextBox[] {
  const items = [...t].sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0)
  const out: TextBox[] = []
  for (const it of items) {
    const h = it.y1 - it.y0
    // turned text (taller than wide) stays as it is
    const flat = (b: TextBox) => b.x1 - b.x0 >= (b.y1 - b.y0) * 0.7 || b.text.length < 3
    const prev = !flat(it) ? undefined : out.find((o) => flat(o) && Math.abs((o.y0 + o.y1) / 2 - (it.y0 + it.y1) / 2) < h * 0.4 && it.x0 - o.x1 < h * 1.2 && it.x0 >= o.x0)
    if (prev) {
      prev.text = `${prev.text}${it.x0 - prev.x1 > h * 0.15 ? ' ' : ''}${it.text}`
      prev.x1 = Math.max(prev.x1, it.x1)
      prev.y0 = Math.min(prev.y0, it.y0)
      prev.y1 = Math.max(prev.y1, it.y1)
    } else out.push({ ...it })
  }
  return out
}
