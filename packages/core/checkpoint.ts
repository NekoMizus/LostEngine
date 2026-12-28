import type { Patch, Project, Region } from './api.ts'
import type { Frame, MapEdit, Selection } from './store.ts'

export type MapSession = {
  selection: Selection
  drafts: MapEdit[]
  related: Patch[]
  undoStack: Frame[]
  redoStack: Frame[]
}
export type Checkpoint = { root: string; revision: number; data: string; texts: string[] }
export type Recovery = {
  time: number
  id: string
  patches: Patch[]
  incoming: Patch[]
  issues: string[]
  undo: number
  redo: number
}
type Input = Omit<MapSession, 'drafts'> & {
  project?: Project
  region: Region
  drafts: Record<string, Pick<MapEdit, 'before' | 'point'>>
}

// Store each version once. Adjacent frames, linked patches and the active draft
// commonly share the same large strings. Keep the current draft even over budget.
export function checkpoint(s: Input, budget = 24 * 1024 * 1024): Checkpoint {
  const { root, revision } = s.project!
  const session: MapSession = {
    selection: s.selection,
    drafts: Object.entries(s.drafts).map(([name, { before, point }]) => ({
      name,
      before,
      point,
      after: s.region[name].source,
    })),
    related: s.related,
    undoStack: [],
    redoStack: [],
  }
  const ids = new Map<string, number>()
  function intern(text: string) {
    if (!ids.has(text)) {
      ids.set(text, ids.size)
      budget -= text.length
    }
    return ids.get(text)!
  }
  const include = (edits: (MapEdit | Patch)[]) => {
    for (const { before, after } of edits) {
      intern(before)
      intern(after)
    }
  }
  include(session.drafts)
  include(session.related)
  // Redo is a stack too. Reserve it before retaining the newest undo frames.
  for (const side of ['redoStack', 'undoStack'] as const) {
    const stack = s[side]
    for (let i = stack.length - 1; i >= 0; i--) {
      const frame = stack[i]
      const length = ids.size
      const remaining = budget
      include(frame.edits)
      include(frame.before.related)
      include(frame.after.related)
      if (budget < 0) {
        for (const [text, id] of ids) if (id >= length) ids.delete(text)
        budget = remaining
        break
      }
      session[side].unshift(frame)
    }
  }
  const data = JSON.stringify(session, (key, value) => {
    if (key === 'selection' || key === 'point') {
      // Viewport hits and search results can carry unrelated metadata.
      const { x, z, level, line, extras } = value as Selection
      return { x, z, level, line, extras: extras?.map(({ map, line }) => ({ map, line })) }
    }
    return (key === 'before' || key === 'after') && typeof value === 'string' ? intern(value) : value
  })
  return { root, revision, data, texts: [...ids.keys()] }
}

export function unpack({ texts, data }: Checkpoint): MapSession {
  const used = new Set<number>()
  const session = JSON.parse(data, (key, value) => {
    if (key !== 'before' && key !== 'after') return value
    if (typeof value === 'object') return value
    if (!Number.isInteger(value) || value < 0 || value >= texts.length)
      throw Error('Invalid checkpoint reference.')
    used.add(value)
    return texts[value]
  })
  if (used.size !== texts.length) throw Error('Unexpected checkpoint text.')
  return session
}
