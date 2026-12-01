/** Mount / unmount the Environment Studio (loaded on demand, so React only loads when it's opened). */
import { createRoot, type Root } from 'react-dom/client'
import { Studio } from './Studio'
import type { StudioApi } from './common'
import { disposeThumbs } from '../thumbs'

let root: Root | null = null

export function mountStudio(el: HTMLElement, api: StudioApi) {
  root ??= createRoot(el)
  root.render(<Studio api={api} />)
}

export function unmountStudio() {
  root?.unmount()
  root = null
  disposeThumbs()
}
