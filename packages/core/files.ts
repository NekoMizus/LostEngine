import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Patch } from './api.ts'

export function filePath(root: string, relative: string) {
  const full = path.resolve(root, relative)
  if (!full.startsWith(root + path.sep) || fs.realpathSync(full) !== full || !fs.statSync(full).isFile())
    throw Error('Invalid project file')
  return full
}
export function readText(root: string, file: string) {
  const p = filePath(root, file)
  if (fs.statSync(p).size > 16 * 1024 * 1024) throw Error('Source file too large')
  const bytes = fs.readFileSync(p)
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes) || text.includes('\0'))
    throw Error('Unsupported text encoding in ' + file)
  return text
}
export function saveFile(root: string, file: string, before: string, after: string) {
  const p = filePath(root, file)
  const unchanged = () => {
    if (readText(root, file) !== before)
      throw Error(file + ' changed outside LostEngine. Reopen the project before saving.')
  }
  unchanged()
  if (before === after) return
  withStagedFile(
    p,
    after,
    (tmp) => {
      unchanged()
      fs.renameSync(tmp, p)
    },
    fs.statSync(p).mode,
  )
}

export function withStagedFile(target: string, text: string, publish: (tmp: string) => void, mode?: number) {
  const tmp = target + '.' + randomUUID() + '.tmp'
  const fd = fs.openSync(tmp, 'wx', mode)
  try {
    try {
      fs.writeFileSync(fd, text)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    publish(tmp)
  } finally {
    // After publication, a cleanup failure must not turn success into a retry.
    try {
      fs.rmSync(tmp, { force: true })
    } catch (e) {
      console.warn('Could not remove temporary file', tmp, e)
    }
  }
}

export function saveBatch(root: string, patches: Iterable<Patch>, publish?: () => void) {
  const written: Patch[] = []
  try {
    for (const p of patches) {
      saveFile(root, p.file, p.before, p.after)
      written.push(p)
    }
    publish?.()
  } catch (e) {
    const failed: string[] = []
    for (const p of written.reverse()) {
      try {
        saveFile(root, p.file, p.after, p.before)
      } catch {
        failed.push(p.file)
      }
    }
    if (failed.length) throw Error('Save failed. Check these files before reloading: ' + failed.join(', '))
    throw e
  }
}

export function walk(root: string, dir: string): string[] {
  if (!fs.existsSync(path.join(root, dir))) return []
  if (fs.lstatSync(path.join(root, dir)).isSymbolicLink()) throw Error('Linked directories are unsupported')
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const name = dir + '/' + e.name
    return e.isDirectory() ? walk(root, name) : e.isFile() ? [name] : []
  })
}
