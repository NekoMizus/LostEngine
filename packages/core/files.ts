import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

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
  const tmp = p + '.' + randomUUID() + '.tmp'
  const unchanged = () => {
    if (readText(root, file) !== before)
      throw Error(file + ' changed outside LostEngine. Reopen the project before saving.')
  }
  unchanged()
  if (before === after) return
  fs.writeFileSync(tmp, after, { flag: 'wx', mode: fs.statSync(p).mode, flush: true })
  try {
    unchanged()
    fs.renameSync(tmp, p)
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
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
