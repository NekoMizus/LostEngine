import fs from 'node:fs'
import path from 'node:path'
import { digest, gameData, operatorFiles, regular, verifyFiles, type Entry } from './inventory.ts'

export function runtimeId(files: Entry[]) {
  return digest(JSON.stringify(files.filter((entry) => !entry.file.startsWith('data/'))))
}
export function manifestFor(runtime: string, files: Entry[]) {
  const body = { format: 'lostengine-release', version: 1, revision: 289, runtime, files }
  return { ...body, id: digest(JSON.stringify(body)) }
}
export type ReleaseManifest = ReturnType<typeof manifestFor>
export type Active = { active?: string; previous?: string }
export function directory(folder: string) {
  if (
    !folder ||
    !path.isAbsolute(folder) ||
    path.parse(folder).root === folder ||
    fs.realpathSync(folder) !== folder ||
    !fs.statSync(folder).isDirectory()
  )
    throw Error('Choose an existing unlinked folder.')
  return folder
}
export function separate(folders: string[]) {
  for (const [i, folder] of folders.entries()) {
    if (folders.some((other, j) => i !== j && (folder === other || folder.startsWith(other + path.sep))))
      throw Error('Keep the runtime, releases, operator configuration and player saves separate.')
  }
}

export function operatorConfig(operator: string) {
  const file = regular(operator, 'server.json', 8192)
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (
    config?.revision !== 289 ||
    typeof config.members !== 'boolean' ||
    typeof config.players !== 'string' ||
    Object.keys(config).some((k) => !['revision', 'members', 'players'].includes(k))
  )
    throw Error('server.json requires revision 289, a members boolean and a separate players directory.')
  const players = directory(config.players)
  const main = path.join(players, 'main')
  if (fs.lstatSync(main, { throwIfNoEntry: false })) directory(main)
  operatorFiles(operator)
  return { players, members: config.members as boolean }
}
export const releaseName = /^release-([0-9a-f]{64})$/
export function releasePath(folder: string, id: string) {
  if (typeof id !== 'string' || !releaseName.test('release-' + id)) throw Error('Invalid release ID.')
  return path.join(folder, 'release-' + id)
}
export function readActive(folder: string): Active {
  if (!fs.lstatSync(path.join(folder, 'active.json'), { throwIfNoEntry: false })) return {}
  const record = JSON.parse(fs.readFileSync(regular(folder, 'active.json', 1024), 'utf8'))
  if (record?.version !== 1 || !record.active || record.active === record.previous)
    throw Error('Invalid active release pointer.')
  releasePath(folder, record.active)
  if (record.previous !== undefined) releasePath(folder, record.previous)
  return { active: record.active, previous: record.previous }
}

export function verifyRelease(root: string, runtime: string, id: string): ReleaseManifest {
  const m = JSON.parse(fs.readFileSync(regular(root, 'release.json', 65536), 'utf8'))
  if (m?.runtime !== runtime) throw Error('This release needs a matching 289 runtime installation.')
  if (
    !Array.isArray(m.files) ||
    m.files.length !== gameData.length ||
    gameData.some((file, i) => m.files[i]?.file !== file) ||
    m.id !== id ||
    JSON.stringify(m) !== JSON.stringify(manifestFor(runtime, m.files))
  )
    throw Error('Invalid release manifest.')
  verifyFiles(root, m.files)
  const expected = new Set(['release.json', ...gameData])
  const check = (name: string) => {
    for (const entry of fs.readdirSync(path.join(root, name), { withFileTypes: true })) {
      const file = name + entry.name
      if (entry.isDirectory() && gameData.some((path) => path.startsWith(file + '/'))) check(file + '/')
      else if (!entry.isFile() || !expected.has(file)) throw Error('Unexpected release entry: ' + file)
    }
  }
  check('')
  return m
}
export function serviceLock(folder: string) {
  const file = path.join(directory(folder), 'service.lock')
  try {
    fs.writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST')
      throw Error('Stop the managed service before switching releases.')
    throw e
  }
  return () => fs.unlinkSync(file)
}
