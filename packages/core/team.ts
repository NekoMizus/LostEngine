import type { Patch } from './api.ts'
import type { ProjectOptions } from './landscape.ts'
import { readMap, origin, squareName } from '../formats/map.ts'
import { checkpoint, unpack } from './checkpoint.ts'
import { dirty, get, go, loadProject, notice, ready, report, set, source, task, useStudio } from './store.ts'

export function connectProjects() {
  let timer: ReturnType<typeof setTimeout> | undefined
  let first = 0
  let tracking = false
  function cancel() {
    clearTimeout(timer)
    timer = undefined
    first = 0
  }
  function write(closing = false) {
    cancel()
    const s = get()
    if (!s.project || s.recovery) return
    window.studio.checkpoint(checkpoint(s), closing).catch((e) => {
      if (s.project === get().project) report(e)
    })
  }
  const unsubscribe = useStudio.subscribe((s, prev) => {
    if (s.project !== prev.project || s.recovery) {
      tracking = false
      return cancel()
    }
    if (!s.project || !s.map) return
    const cursor = s.redoStack !== prev.redoStack || s.undoStack !== prev.undoStack
    const edited = cursor || s.drafts !== prev.drafts || s.related !== prev.related
    if (edited) {
      // Undo may return to a clean map with outstanding redo. Save keeps the
      // stacks in memory but clears its own checkpoint in the worker.
      const active = dirty(s) || (cursor && !!s.redoStack.length)
      if (tracking && !active && cursor) window.studio.discardDraft().catch(report)
      tracking = active
      if (!active) return cancel()
    }
    if (!tracking) return
    // Never queue an old draft behind an in-flight save. Re-arm on failure.
    if (s.busy && (s.review || s.panel === 'shared')) return cancel()
    // A clean window can close without a prompt. Queue the redo checkpoint
    // before the renderer tells the desktop that the map is clean.
    if (!dirty(s) && (cursor || (s.busy && !prev.busy && timer))) return write()
    if (!edited && s.selection === prev.selection && !(prev.busy && !s.busy)) return
    clearTimeout(timer)
    first ||= Date.now()
    timer = setTimeout(write, Math.max(0, Math.min(300, first + 2000 - Date.now())))
  })
  const keep = window.studio.onKeepDraft(() => write(true))
  const off = window.studio.onChanges(({ root, revision, files }) => {
    const s = get()
    if (s.project?.root === root && s.project.revision === revision)
      set({ external: [...new Set([...s.external, ...files])] })
  })
  return () => {
    cancel()
    unsubscribe()
    keep()
    off()
  }
}

export function newProject() {
  if (ready()) set({ panel: 'newProject', error: '', message: '' })
}

export async function createProject(options: ProjectOptions) {
  if (!ready()) return
  if (
    (get().hudDraft || Object.keys(get().gameDrafts).length) &&
    !confirm('Creating a project discards design drafts. Continue?')
  )
    return
  await task(
    'Copying Content and validating maps',
    async () => {
      const project = await window.studio.createProject(options)
      set({ cancelProject: false })
      await loadProject('default', undefined, project)
    },
    { cancelProject: true },
  )
}

export function jumpToChange(file: string) {
  if (!ready()) return
  const name = /^maps\/(m\d+_\d+)\.jm2$/.exec(file)?.[1]
  if (name && get().project?.maps.includes(name)) {
    const { x, z } = origin(name)
    set({ panel: null })
    return go({ x: x + 32, z: z + 32, level: 0 })
  }
  if (get().project?.files.includes(file)) return source(file)
}

export function resumeDraft() {
  const record = get().recovery
  if (!record || record.issues.length) return
  return task('Restoring map draft', async () => {
    try {
      const { selection, related, drafts, undoStack, redoStack } = unpack(
        await window.studio.resume(record.id),
      )
      const map = squareName(selection.x, selection.z)
      const region = await window.studio.squares([map, ...(selection.extras ?? []).map((p) => p.map)])
      for (const draft of drafts) region[draft.name] = readMap(draft.after)
      set({
        map,
        selection,
        focus: { ...selection, reset: true },
        related,
        undoStack,
        redoStack,
        drafts: Object.fromEntries(drafts.map(({ name, before, point }) => [name, { before, point }])),
        region,
        panel: null,
        recovery: undefined,
        selected: undefined,
        tool: 'Select',
      })
      notice('Map draft resumed. Content is unchanged.')
    } catch (e) {
      const recovery = await window.studio.recovery()
      set({ recovery, panel: recovery ? 'recover' : null })
      throw e
    }
  })
}
export function discardRecovery() {
  const record = get().recovery
  if (!record || !confirm('Permanently discard this map draft and its history?')) return
  return task('Discarding checkpoint', async () => {
    await window.studio.discardDraft(record.id)
    set({ panel: null, recovery: undefined })
  })
}

export function saveTransfer(id: string) {
  if (!ready()) return
  return task('Saving map transfer', async () => {
    const name = await window.studio.saveTransfer(id)
    set({ panel: null })
    await reloadSaved(
      'Replaced ' + name + '. Previous square saved in Save history.',
      get().map === name ? undefined : name,
    )
  })
}

async function reloadSaved(message: string, target?: string) {
  try {
    await loadProject('reload', target)
  } catch (error) {
    throw Error(message + ' Reload failed. ' + (error as Error).message)
  }
  if (!get().recovery) notice(message)
}

export function restoreSave(id: number) {
  if (!ready()) return
  return task('Restoring files and backing up current versions', async () => {
    await window.studio.restore(id)
    set({ panel: null })
    await reloadSaved('Restore complete. Previous files are in Save history.')
  })
}

export async function saveMerge(patches: Patch[], restart: () => void) {
  return task('Saving merged changes', async () => {
    try {
      await window.studio.save(patches)
    } catch (e) {
      restart()
      throw e
    }
    set({ drafts: {}, related: [], review: undefined, panel: null })
    await reloadSaved(
      patches.some((p) => p.before !== p.after)
        ? 'Saved the merged changes.'
        : 'Accepted the version on disk.',
    )
  })
}
