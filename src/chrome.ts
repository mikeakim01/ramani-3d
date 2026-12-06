/**
 * The phone's status bar and browser bars follow the page's theme colour. The build screen and the
 * 3D view are always dark, so while either is open the theme colour is dark too, even in light mode.
 */
const why = new Set<string>()
const metas = () => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
export function darkChrome(reason: string, on: boolean) {
  if (on) why.add(reason)
  else why.delete(reason)
  for (const m of metas()) {
    m.dataset.light ??= m.content
    m.content = why.size ? '#0a0a0b' : m.dataset.light
  }
}
