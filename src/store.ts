/**
 * The project store: the single source of truth for the plan.
 *
 * The model is a plain mutable object — the plan editor changes it in place while a drag is
 * under way — and every finished edit is committed with a label. A commit records the change
 * (see history.ts) and bumps `rev`, which views watch to redraw. Undo and redo apply recorded
 * changes back to the same object.
 *
 * Built on Zustand's framework-free store, so the React shell can subscribe to it directly.
 */
import { createStore } from 'zustand/vanilla'
import { apply, change, snapshot, type Change } from './history'
import { emptyProject, type Project } from './model'

export interface ProjectState {
  project: Project
  /** bumped on every load, commit, undo and redo */
  rev: number
  past: Change[]
  future: Change[]
}

const LIMIT = 200

export function createProjectStore(initial: Project = emptyProject()) {
  const store = createStore<ProjectState>(() => ({ project: initial, rev: 0, past: [], future: [] }))
  /** the model as of the last commit, to diff the next one against */
  let base = snapshot(initial)

  const bump = (s: Partial<ProjectState>) => store.setState((st) => ({ ...s, rev: st.rev + 1 }))

  return {
    store,
    get project() { return store.getState().project },
    /** replace the whole project (open, upload, resume); clears history */
    load(p: Project) {
      base = snapshot(p)
      store.setState((st) => ({ project: p, past: [], future: [], rev: st.rev + 1 }))
    },
    /** start history afresh from the current project */
    resetHistory() {
      base = snapshot(store.getState().project)
      bump({ past: [], future: [] })
    },
    /** record the edits made since the last commit under `label`; false if nothing changed */
    commit(label = 'Edit') {
      const { project, past } = store.getState()
      const c = change(label, base, project)
      if (!c) { bump({}); return false }
      base = snapshot(project)
      bump({ past: [...past, c].slice(-LIMIT), future: [] })
      return true
    },
    /** undo the last change; returns its label, or null */
    undo(): string | null {
      const { project, past, future } = store.getState()
      const c = past[past.length - 1]
      if (!c) return null
      apply(project, c.undo)
      base = snapshot(project)
      bump({ past: past.slice(0, -1), future: [...future, c] })
      return c.label
    },
    redo(): string | null {
      const { project, past, future } = store.getState()
      const c = future[future.length - 1]
      if (!c) return null
      apply(project, c.redo)
      base = snapshot(project)
      bump({ past: [...past, c], future: future.slice(0, -1) })
      return c.label
    },
    get canUndo() { return store.getState().past.length > 0 },
    get canRedo() { return store.getState().future.length > 0 },
  }
}

export type ProjectStore = ReturnType<typeof createProjectStore>
