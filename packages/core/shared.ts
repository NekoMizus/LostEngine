import fs from 'node:fs'
import path from 'node:path'
import { fingerprint } from './backups.ts'
import { readText } from './files.ts'
import { roots } from '../packer/full.ts'
import type { Patch } from './api.ts'
import type { Workspace } from './project.ts'
import type { MergeReview } from './merge.ts'

export type ExternalChanges = { root: string; revision: number; files: string[] }

export function mergeInputs(ws: Workspace, patches: Patch[]): MergeReview {
  const review: MergeReview = { maps: [], related: [], problems: [] }
  for (const patch of patches) {
    if (/^maps\/m\d+_\d+\.jm2$/.test(patch.file)) {
      try {
        if (!ws.maps.includes(patch.file.slice(5, -4))) throw Error('Unknown square.')
        const incoming = readText(ws.root, patch.file)
        review.maps.push({ ...patch, incoming })
      } catch {
        review.problems.push(patch.file + ' was removed or is unreadable. Restore the file before merging.')
      }
    } else review.related.push(patch)
  }
  if (!review.problems.length) {
    try {
      ws.checkPatches([...review.related, ...review.maps.map((p) => ({ ...p, before: p.incoming }))])
    } catch (e) {
      review.problems.push((e as Error).message + ' Resolve linked sources and ID assignments separately.')
    }
  }
  return review
}

// Watch directories so atomic replacement, creation and deletion are all visible.
// File contents are always read again during review and save, even if events were lost.
export function watchProject(ws: Workspace, notify: (changes: ExternalChanges) => void) {
  const watchers: fs.FSWatcher[] = []
  const changed = new Set<string>()
  const published = new Map<string, string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  function flush() {
    const files = [...changed].filter((file) => {
      const expected = published.get(file)
      published.delete(file)
      if (!expected) return true
      try {
        return fingerprint(readText(ws.root, file)) !== expected
      } catch {
        return true
      }
    })
    changed.clear()
    if (files.length && !closed) notify({ root: ws.root, revision: ws.revision, files: files.sort() })
  }
  function schedule(file: string) {
    if (closed || file.endsWith('.tmp')) return
    changed.add(file)
    clearTimeout(timer)
    timer = setTimeout(flush, 250)
  }
  for (const dir of roots) {
    const full = path.join(ws.root, dir)
    if (!fs.existsSync(full)) continue
    try {
      if (fs.realpathSync(full) !== full) continue
      const watcher = fs.watch(full, { recursive: true, persistent: false }, (_, file) => {
        schedule(file ? dir + '/' + file.split(path.sep).join('/') : dir)
      })
      watcher.on('error', () => schedule(dir + ' (watch unavailable)'))
      watchers.push(watcher)
    } catch {
      schedule(dir + ' (watch unavailable)')
    }
  }
  return {
    saved(patches: Patch[]) {
      for (const p of patches) published.set(p.file, fingerprint(p.after))
    },
    close() {
      closed = true
      clearTimeout(timer)
      for (const watcher of watchers) watcher.close()
    },
  }
}
