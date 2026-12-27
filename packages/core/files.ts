import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { scriptFilename } from './script.ts'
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

export function withStagedFile<T>(target: string, text: string, publish: (tmp: string) => T, mode?: number) {
  const tmp = target + '.' + randomUUID() + '.tmp'
  const fd = fs.openSync(tmp, 'wx', mode)
  try {
    try {
      fs.writeFileSync(fd, text)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    return publish(tmp)
  } finally {
    // After publication, a cleanup failure must not turn success into a retry.
    try {
      fs.rmSync(tmp, { force: true })
    } catch (e) {
      console.warn('Could not remove temporary file', tmp, e)
    }
  }
}

function validFolderName(name: string) {
  return name.length > 0 && !/[\\:\0]|[. ]$/.test(name)
}

function scriptFolder(root: string, folder: string) {
  const parts = folder.split('/')
  if (parts[0] !== 'scripts' || !parts.every(validFolderName))
    throw Error('Choose an existing folder under scripts.')
  const dir = path.join(root, ...parts)
  if (fs.realpathSync(dir) !== dir || !fs.statSync(dir).isDirectory())
    throw Error('Choose a folder without links.')
  return dir
}

export function scriptFolders(root: string, folder = 'scripts'): string[] {
  const dir = scriptFolder(root, folder)
  return [
    folder,
    ...fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && validFolderName(e.name))
      .flatMap((e) => scriptFolders(root, folder + '/' + e.name)),
  ]
}

export function scriptTarget(root: string, file: string) {
  if (!file.endsWith('.rs2')) throw Error('Expected a .rs2 file under scripts.')
  return creationTarget(root, file)
}

// Configuration creation is only available to the worker's reviewed transactions.
export function creationTarget(root: string, file: string) {
  const split = file.lastIndexOf('/')
  const name = file.slice(split + 1)
  if (
    split < 0 ||
    (!/^scripts\/general\/configs\/quest_[a-z][a-z0-9_]{0,39}\.varp$/.test(file) &&
      !/^scripts\/general\/configs\/(?:(?:travel|cutscene|patrol)_[a-z][a-z0-9_]{0,23}\.npc|patrol_[a-z][a-z0-9_]{0,23}\.varn|course_[a-z][a-z0-9_]{0,23}\.(?:loc|varp))$/.test(
        file,
      ) &&
      scriptFilename(name) !== name)
  )
    throw Error('Invalid creation target.')
  const dir = scriptFolder(root, file.slice(0, split))
  if (fs.readdirSync(dir).some((entry) => entry.toLowerCase() === name.toLowerCase()))
    throw Error(file + ' already exists. Choose another filename.')
  return path.join(dir, name)
}

function createScript(root: string, file: string, after: string) {
  const target = creationTarget(root, file)
  const staged = withStagedFile(target, after, (tmp) => {
    const identity = fs.lstatSync(tmp, { bigint: true })
    fs.linkSync(tmp, creationTarget(root, file))
    return identity
  })
  // A replacement may have identical text. Only remove the file we published.
  return () => {
    const current = fs.lstatSync(filePath(root, file), { bigint: true })
    if (
      current.dev !== staged.dev ||
      current.ino !== staged.ino ||
      current.birthtimeNs !== staged.birthtimeNs ||
      readText(root, file) !== after
    )
      throw Error('Created file changed.')
    fs.unlinkSync(target)
  }
}

export function saveBatch(root: string, patches: Iterable<Patch>, publish?: () => void) {
  const written: { file: string; rollback: () => void }[] = []
  try {
    for (const p of patches) {
      if (p.create) written.push({ file: p.file, rollback: createScript(root, p.file, p.after) })
      else {
        saveFile(root, p.file, p.before, p.after)
        written.push({ file: p.file, rollback: () => saveFile(root, p.file, p.after, p.before) })
      }
    }
    publish?.()
  } catch (e) {
    const failed: string[] = []
    for (const p of written.reverse()) {
      try {
        p.rollback()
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
