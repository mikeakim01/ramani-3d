/**
 * A small vector PDF writer for drawing sheets. Pages are described in paper millimetres
 * with the origin at the top-left (y down), like the plan; the writer converts to PDF
 * points. Lines are true to scale, so a sheet printed at 100 % measures correctly.
 *
 * Fonts are the PDF base-14 Helvetica and Helvetica-Bold (every viewer has them, nothing is
 * embedded); text is WinAnsi, which covers ², °, ×, · and the dashes. Content streams are
 * deflated with fflate.
 */
import { zlibSync } from 'fflate'

export interface P { x: number; y: number }
type Rgb = [number, number, number]

const PT = 72 / 25.4
const f = (v: number) => (Math.abs(v) < 1e-9 ? '0' : (Math.round(v * 1000) / 1000).toString())
const col = (c: Rgb) => c.map((v) => f(v)).join(' ')

/** Helvetica advance widths (1/1000 em) for ASCII 32–126; others are taken as 556 */
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
const HELVB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]

/** text width in em */
export function textWidth(s: string, bold = false): number {
  const t = bold ? HELVB : HELV
  let w = 0
  for (const ch of s) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? t[c - 32] : 556 }
  return w / 1000
}

const WIN: Record<string, number> = { '—': 0x97, '–': 0x96, '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85, '€': 0x80 }
/** a PDF string literal in WinAnsi */
function lit(s: string) {
  let out = '('
  for (const ch of s) {
    const c = ch.charCodeAt(0)
    const b = WIN[ch] ?? (c < 256 ? c : 63)
    if (b === 40 || b === 41 || b === 92) out += '\\' + String.fromCharCode(b)
    else if (b < 32 || b > 126) out += '\\' + b.toString(8).padStart(3, '0')
    else out += String.fromCharCode(b)
  }
  return out + ')'
}

export interface TextOpts { align?: 'left' | 'center' | 'right'; bold?: boolean; rot?: number; color?: Rgb }

/** One page, in millimetres from the top-left corner. */
export class Page {
  ops: string[] = []
  constructor(public w: number, public h: number) {
    // millimetres, y down
    this.ops.push(`${f(PT)} 0 0 ${f(-PT)} 0 ${f(h * PT)} cm`, '1 J 1 j')
  }
  /** stroke settings: width in mm, colour, optional dash pattern in mm */
  pen(width: number, color: Rgb = [0, 0, 0], dash: number[] = []) {
    this.ops.push(`${f(width)} w ${col(color)} RG [${dash.map(f).join(' ')}] 0 d`)
    return this
  }
  fillColor(c: Rgb) { this.ops.push(`${col(c)} rg`); return this }
  line(a: P, b: P) { this.ops.push(`${f(a.x)} ${f(a.y)} m ${f(b.x)} ${f(b.y)} l S`); return this }
  polyline(pts: P[], close = false) {
    if (pts.length < 2) return this
    this.ops.push(pts.map((p, i) => `${f(p.x)} ${f(p.y)} ${i ? 'l' : 'm'}`).join(' ') + (close ? ' h S' : ' S'))
    return this
  }
  rect(x: number, y: number, w: number, h: number, mode: 'S' | 'f' | 'B' = 'S') { this.ops.push(`${f(x)} ${f(y)} ${f(w)} ${f(h)} re ${mode}`); return this }
  /** filled (and outlined) shapes made of rings; holes cut out with the even-odd rule */
  shapes(rings: P[][], mode: 'f*' | 'B*' = 'B*') {
    if (!rings.length) return this
    this.ops.push(rings.map((r) => r.map((p, i) => `${f(p.x)} ${f(p.y)} ${i ? 'l' : 'm'}`).join(' ') + ' h').join(' ') + ' ' + mode)
    return this
  }
  /** a circular arc from angle a0 sweeping by `sweep` (radians, y down) */
  arc(c: P, r: number, a0: number, sweep: number) {
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)))
    const step = sweep / n, k = (4 / 3) * Math.tan(step / 4)
    let a = a0
    let s = `${f(c.x + r * Math.cos(a))} ${f(c.y + r * Math.sin(a))} m`
    for (let i = 0; i < n; i++) {
      const b = a + step
      const p1 = { x: c.x + r * (Math.cos(a) - k * Math.sin(a)), y: c.y + r * (Math.sin(a) + k * Math.cos(a)) }
      const p2 = { x: c.x + r * (Math.cos(b) + k * Math.sin(b)), y: c.y + r * (Math.sin(b) - k * Math.cos(b)) }
      s += ` ${f(p1.x)} ${f(p1.y)} ${f(p2.x)} ${f(p2.y)} ${f(c.x + r * Math.cos(b))} ${f(c.y + r * Math.sin(b))} c`
      a = b
    }
    this.ops.push(s + ' S')
    return this
  }
  circle(c: P, r: number, mode: 'S' | 'f' | 'B' = 'S') {
    const k = 0.5523 * r
    this.ops.push(`${f(c.x + r)} ${f(c.y)} m ${f(c.x + r)} ${f(c.y + k)} ${f(c.x + k)} ${f(c.y + r)} ${f(c.x)} ${f(c.y + r)} c ${f(c.x - k)} ${f(c.y + r)} ${f(c.x - r)} ${f(c.y + k)} ${f(c.x - r)} ${f(c.y)} c ${f(c.x - r)} ${f(c.y - k)} ${f(c.x - k)} ${f(c.y - r)} ${f(c.x)} ${f(c.y - r)} c ${f(c.x + k)} ${f(c.y - r)} ${f(c.x + r)} ${f(c.y - k)} ${f(c.x + r)} ${f(c.y)} c ${mode}`)
    return this
  }
  /**
   * Text with its baseline at p. `size` is the capital height in mm (2.5 mm reads like
   * 10 pt). `rot` turns it (radians, clockwise on the sheet; -π/2 reads up the page).
   */
  text(p: P, s: string, size: number, o: TextOpts = {}): this {
    if (!s) return this
    // "²" and "³" are drawn as a small raised 2 or 3: not every viewer's stand-in for Helvetica has the glyphs
    if (/[²³]/.test(s)) {
      const parts = s.split(/([²³])/)
      const sup = size * 0.62
      const digit = (t: string) => (t === '²' ? '2' : '3')
      const total = parts.reduce((w, t, i) => w + (i % 2 ? this.measure(digit(t), sup, o.bold) + 0.1 : this.measure(t, size, o.bold)), 0)
      const r = o.rot ?? 0, c = Math.cos(r), sn = Math.sin(r)
      let x = o.align === 'center' ? -total / 2 : o.align === 'right' ? -total : 0
      const at = (dx: number, up: number): P => ({ x: p.x + dx * c + up * sn, y: p.y + dx * sn - up * c })
      parts.forEach((t, i) => {
        if (i % 2) { this.text(at(x + 0.1, size * 0.55), digit(t), sup, { ...o, align: 'left' }); x += this.measure(digit(t), sup, o.bold) + 0.1 }
        else { this.text(at(x, 0), t, size, { ...o, align: 'left' }); x += this.measure(t, size, o.bold) }
      })
      return this
    }
    const em = size / 0.718
    const w = textWidth(s, o.bold) * em
    const dx = o.align === 'center' ? -w / 2 : o.align === 'right' ? -w : 0
    const r = o.rot ?? 0, c = Math.cos(r), sn = Math.sin(r)
    const x = p.x + dx * c, y = p.y + dx * sn
    this.ops.push(`BT /${o.bold ? 'F2' : 'F1'} 1 Tf ${col(o.color ?? [0, 0, 0])} rg ${f(em * c)} ${f(em * sn)} ${f(em * sn)} ${f(-em * c)} ${f(x)} ${f(y)} Tm ${lit(s)} Tj ET`)
    return this
  }
  /** the width in mm that text() would give */
  measure(s: string, size: number, bold = false): number { return textWidth(s.replace(/[²³]/g, '2'), bold) * (size / 0.718) }
}

/** The PDF file for some pages. */
export function pdfFile(pages: Page[], info: { title: string; author?: string; subject?: string }): Uint8Array {
  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); size += u.length }
  const obj = (n: number, body: string | Uint8Array[], dict?: string) => {
    offsets[n] = size
    if (typeof body === 'string') { push(`${n} 0 obj\n${body}\nendobj\n`); return }
    push(`${n} 0 obj\n${dict}\nstream\n`)
    for (const b of body) push(b)
    push('\nendstream\nendobj\n')
  }
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  const fixed = 5
  const kids = pages.map((_, i) => `${fixed + 1 + i * 2} 0 R`).join(' ')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const d = new Date()
  const pdfDate = `D:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}00Z`
  obj(5, `<< /Title ${lit(info.title)} /Author ${lit(info.author ?? '')} /Subject ${lit(info.subject ?? '')} /Creator (Ramani 3D) /Producer (Ramani 3D) /CreationDate (${pdfDate}) >>`)
  pages.forEach((p, i) => {
    const n = fixed + 1 + i * 2
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(p.w * PT)} ${f(p.h * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${n + 1} 0 R >>`)
    const data = zlibSync(enc.encode(p.ops.join('\n')), { level: 9 })
    obj(n + 1, [data], `<< /Length ${data.length} /Filter /FlateDecode >>`)
  })
  const xref = size
  const count = fixed + 1 + pages.length * 2
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`
  for (let i = 1; i < count; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  push(x + `trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const out = new Uint8Array(size)
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return out
}
