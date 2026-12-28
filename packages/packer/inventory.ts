import { createHash } from 'node:crypto'
import forge from 'node-forge'
import fs from 'node:fs'
import path from 'node:path'
import { hudData } from '../formats/hud.ts'

// Only files produced by the 289 compiler and needed by the game. No build
// state, source trees, player profiles, management routes or editor preferences.
const tables =
  'dbrow dbtable enum flo hunt idk inv loc mesanim npc obj param script seq spotanim struct varbit varn varp vars'
export const packedFiles = [
  ...['dat', 'idx0', 'idx1', 'idx2', 'idx3', 'idx4'].map((ext) => 'main_file_cache.' + ext),
  ...'config interface media sounds textures title versionlist'.split(' ').map((name) => 'client/' + name),
  ...tables.split(' ').flatMap((name) => ['server/' + name + '.dat', 'server/' + name + '.idx']),
  'server/category.dat',
  'server/interface.dat',
  'server/maps',
  'server/maps.idx',
]
  .map((file) => 'data/pack/' + file)
  .sort()

export const zones = ['free2play.csv', 'multiway.csv']
export const gameData = [
  ...packedFiles,
  hudData,
  'data/raw/wordenc',
  ...zones.map((name) => 'data/zones/maps/' + name),
]

export const clientFiles = [
  'view/client.ejs',
  'public/client/client.js',
  'public/client/ondemandworker.js',
  'public/client/tinymidipcm.wasm',
  'public/client/SCC1_Florestan.sf2',
]
const keyFile = 'data/config/private.pem'
export const prerequisites = [...clientFiles, keyFile]
export const platform = { os: 'linux', arch: 'x64', minimumNode: 24 } as const

export type Entry = { file: string; bytes: number; sha256: string }

export function digest(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

export function regular(root: string, file: string, limit = 256 * 1024 * 1024) {
  const full = path.join(root, file)
  const stat = fs.statSync(full, { throwIfNoEntry: false })
  if (
    !stat?.isFile() ||
    !stat.size ||
    stat.size > limit ||
    fs.realpathSync(full) !== full ||
    !full.startsWith(root + path.sep) ||
    path.relative(root, full).split(path.sep).join('/') !== file
  )
    throw Error('Missing, linked or invalid file: ' + file)
  return full
}

export function measure(root: string, file: string): Entry {
  const data = fs.readFileSync(regular(root, file))
  return { file, bytes: data.length, sha256: digest(data) }
}

export function verifyFiles(root: string, files: Entry[]) {
  for (const entry of files) {
    const actual = measure(root, entry.file)
    if (actual.bytes !== entry.bytes || actual.sha256 !== entry.sha256)
      throw Error('Size or checksum mismatch: ' + entry.file)
  }
}

export function operatorFiles(root: string, revision = 289) {
  for (const file of clientFiles) regular(root, file, 16 * 1024 * 1024)
  const key = regular(root, keyFile, 16384)
  const client = fs.readFileSync(path.join(root, 'public/client/client.js'), 'utf8')
  const marker = /\.p1\(255\),this\.[\w$]+\.p2\((\d+)\)/.exec(client)
  if (marker && Number(marker[1]) !== revision)
    throw Error('Expected client ' + revision + ', found login revision ' + marker[1] + '.')
  // Compare the public values consumed by this client with the supplied key.
  const literals = /BigInt\(["'](\d+)["']\),\s*BigInt\(["'](\d+)["']\)/.exec(client)
  try {
    // Electron's native key reader rejects the bundled 289 login key.
    // Use the same PEM parser as the Engine, both in the worker and in Node.
    const { n, e } = forge.pki.privateKeyFromPem(fs.readFileSync(key, 'ascii'))
    if (marker && n.toString(10) === literals?.[1] && e.toString(10) === literals[2]) return key
  } catch {
    // Never print private key contents or the crypto library's diagnostics.
  }
  throw Error('Supply a supported ' + revision + ' client and its matching private key.')
}

export function gameManifest(files: Entry[]) {
  const body = { format: 'lostengine-local', version: 1, revision: 289, platform, prerequisites, files }
  return { ...body, id: digest(JSON.stringify(body)) }
}
export type GameManifest = ReturnType<typeof gameManifest>

export function verifyGame(root: string) {
  const data = JSON.parse(fs.readFileSync(regular(root, 'manifest.json', 4 * 1024 * 1024), 'utf8'))
  if (
    !Array.isArray(data?.files) ||
    data.files.length > 10000 ||
    JSON.stringify(data) !== JSON.stringify(gameManifest(data.files))
  )
    throw Error('Invalid local game manifest.')
  const files: Entry[] = data.files
  const names = new Set(files.map((entry) => entry.file))
  if (
    names.size !== files.length ||
    [
      ...gameData,
      'runtime/engine/World.js',
      'runtime/web.js',
      'start.mjs',
      'START.txt',
      'LICENSE',
      'THIRD_PARTY_NOTICES.txt',
    ].some((name) => !names.has(name))
  )
    throw Error('Incomplete local game manifest.')
  verifyFiles(root, files)
  return data as GameManifest
}
