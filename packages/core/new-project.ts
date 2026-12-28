import fs from 'node:fs'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { hudFile } from '../formats/hud.ts'
import { origin, type Point } from '../formats/map.ts'
import { MapBuild } from '../packer/build.ts'
import { roots } from '../packer/full.ts'
import { filePath, readText, walk, withStagedFile } from './files.ts'
import { fingerprint } from './backups.ts'
import { sourceProfiles } from '../revisions/index.ts'
import { detect } from '../revisions/detect.ts'
import { Workspace } from './project.ts'
import { coveragePlan, projectName, type Landscape, type ProjectOptions, type Template } from './landscape.ts'
import { squareTile } from './square.ts'
import { squareFloors, squareSource } from './create-square.ts'

const notices =
  /^(?:(?:licenses?|licence|copying|notices?|copyright|third[-_]party[-_]notices?)(?:[-_][\w-]+)?(?:\.(?:md|txt|rst))?|readme\.md)$/i
const excluded =
  /^(?:\.|node_modules$|dist$|out(?:put)?$|builds?$|target$|cache$|settings\b|credentials?\b|secrets?\b|id_(?:rsa|dsa|ed25519|ecdsa)\b)/i
// Restrict copies to source and asset formats in the supported Content revisions.
const sourceFile =
  /\.(?:rs2|constant|dbrow|dbtable|enum|flo|hunt|idk|if|inv|loc|mesanim|npc|obj|param|seq|spotanim|struct|varbit|varn|varp|vars|jm2|anim|base|frame|ob2|fm|opt|jpg|png|mid|synth|order|pack)$/i
const tables =
  /^(?:maps\/(?:labels\.txt|(?:multiway|free2play|ignore)\.csv)|wordenc\/(?:badenc|domainenc|fragmentsenc|tldlist)\.txt)$/
const required = ['pack', 'scripts', 'maps', 'models', 'textures']

function directory(folder: string) {
  if (
    !folder ||
    !path.isAbsolute(folder) ||
    fs.realpathSync(folder) !== path.resolve(folder) ||
    !fs.lstatSync(folder).isDirectory()
  )
    throw Error('Select a local folder without links.')
  return path.resolve(folder)
}

function inventory(root: string) {
  const files: string[] = []
  const folders: string[] = []
  let bytes = 0
  function scan(file: string) {
    const full = path.join(root, file)
    const stat = fs.lstatSync(full)
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1))
      throw Error('Linked template entry: ' + file)
    const name = path.basename(file)
    if (excluded.test(name)) return
    if (stat.isDirectory()) {
      if (!file.includes('/') && notices.test(name)) return
      folders.push(file)
      for (const child of fs.readdirSync(full)) scan(file + '/' + child)
    } else {
      if (!stat.isFile()) throw Error('Expected a regular file: ' + file)
      if (!sourceFile.test(name) && !notices.test(name) && !tables.test(file) && file !== hudFile) return
      files.push(file)
      bytes += stat.size
    }
  }
  const entries = fs.readdirSync(root)
  for (const name of required) if (!entries.includes(name)) throw Error('Missing template directory: ' + name)
  for (const entry of entries) {
    if (roots.includes(entry) || entry === 'wordenc' || notices.test(entry)) scan(entry)
  }
  for (const name of required) if (!folders.includes(name)) throw Error('Missing template directory: ' + name)
  return { files, folders, bytes }
}

// A customized ID list may depend on the template's Git branch for detection.
// Keep that hint outside Content. A new checkout or a changed ID list supersedes it.
function profileFile(folder: string, root: string) {
  return path.join(folder, 'profile-' + fingerprint(root) + '.json')
}
export function rememberProfile(folder: string, { root, revision }: Workspace) {
  const file = profileFile(folder, root)
  if (detect(root) === revision) {
    fs.rmSync(file, { force: true })
    return
  }
  const model = fingerprint(readText(root, 'pack/model.pack'))
  withStagedFile(file, JSON.stringify({ revision, model }), (tmp) => fs.renameSync(tmp, file), 0o600)
}
export function copyProfile(folder: string, selected: string) {
  const root = fs.realpathSync(selected)
  const file = profileFile(folder, root)
  if (!fs.existsSync(file) || fs.existsSync(path.join(root, '.git'))) return
  try {
    const { revision, model } = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (
      sourceProfiles.some((p) => p.revision === revision) &&
      model === fingerprint(readText(root, 'pack/model.pack'))
    )
      return revision as number
  } catch {
    return
  }
}

export function inspectTemplate(folder: string, revision?: number): Template {
  const root = directory(folder)
  const { bytes } = inventory(root)
  const ws = new Workspace(root, revision)
  try {
    readText(root, 'maps/labels.txt')
    return { root, revision: ws.revision, maps: ws.maps.length, bytes }
  } finally {
    ws.index.close()
  }
}

function generate(root: string, landscape: Landscape) {
  const { names, start } = coveragePlan(landscape)
  const catalog = squareFloors(root, walk(root, 'scripts'))
  const grass = squareTile(catalog, 'grass')
  const outer = squareTile(catalog, landscape.terrain)
  const registrations: string[] = []
  const free: string[] = []
  for (const name of names) {
    const o = origin(name)
    const text = squareSource((x, z) =>
      Math.abs(o.x + x - start.x) <= 3 && Math.abs(o.z + z - start.z) <= 3 ? grass : outer,
    )
    fs.writeFileSync(path.join(root, 'maps', name + '.jm2'), text, { flag: 'wx' })
    for (const symbol of [name, 'l' + name.slice(1)]) registrations.push(registrations.length + '=' + symbol)
    // The 289 runtime reads individual 8 × 8 zones, even though the world
    // map compiler also understands ranges.
    for (let x = 0; x < 64; x += 8)
      for (let z = 0; z < 64; z += 8) free.push(['0', name.slice(1), x, z].join('_'))
  }
  fs.writeFileSync(path.join(root, 'maps/free2play.csv'), free.join('\n') + '\n', { flag: 'wx' })
  for (const file of ['multiway.csv', 'ignore.csv'])
    fs.writeFileSync(path.join(root, 'maps', file), '', { flag: 'wx' })
  fs.writeFileSync(
    path.join(root, 'maps/labels.txt'),
    '=Landscape/start,' + start.x + ',' + start.z + ',1\n',
    { flag: 'wx' },
  )
  fs.writeFileSync(path.join(root, 'pack/map.pack'), registrations.join('\n') + '\n', { flag: 'wx' })
}

function destination(root: string, parent: string, name: string) {
  const target = path.join(directory(parent), projectName(name))
  if (target === root || target.startsWith(root + path.sep) || root.startsWith(target + path.sep))
    throw Error('Choose a destination outside the template.')
  if (fs.lstatSync(target, { throwIfNoEntry: false })) throw Error('That destination already exists.')
  return target
}

// Never clean a directory that has been replaced while the worker yielded.
function identity(folder: string) {
  const original = fs.lstatSync(folder, { bigint: true })
  return () => {
    const current = fs.lstatSync(folder, { bigint: true, throwIfNoEntry: false })
    return (
      current?.isDirectory() &&
      current.ino === original.ino &&
      current.dev === original.dev &&
      current.birthtimeNs === original.birthtimeNs &&
      fs.realpathSync(folder) === folder
    )
  }
}

function publish(stage: string, target: string) {
  // POSIX rename can silently replace another user's empty directory. Claim
  // the name exclusively first. Windows already rejects an existing directory.
  if (process.platform === 'win32') return fs.renameSync(stage, target)
  fs.mkdirSync(target, { mode: 0o700 })
  const reserved = identity(target)
  try {
    fs.renameSync(stage, target)
  } catch (error) {
    if (reserved() && !fs.readdirSync(target).length) fs.rmdirSync(target)
    throw error
  }
}

export async function createProject(
  template: Template,
  parent: string,
  { name, landscape }: ProjectOptions,
  signal?: AbortSignal,
  desktop?: { backups: string; login?: Point },
) {
  const root = directory(template.root)
  const target = destination(root, parent, name)
  if (landscape && template.revision !== 289) throw Error('Empty landscape requires revision 289.')
  if (landscape) coveragePlan(landscape)
  signal?.throwIfAborted()
  const { files, folders } = inventory(root)
  const stage = fs.mkdtempSync(path.join(parent, '.lostengine-'))
  const owned = identity(stage)
  async function check() {
    await setImmediate()
    signal?.throwIfAborted()
    if (!owned()) throw Error('Staging folder changed during project creation.')
  }
  let workspace: Workspace | undefined
  try {
    for (const folder of folders) {
      if (landscape && folder.startsWith('maps/')) continue
      fs.mkdirSync(path.join(stage, folder))
    }
    for (let i = 0; i < files.length; i++) {
      if (i % 64 === 0) await check()
      const file = files[i]
      if (landscape && (file.startsWith('maps/') || file === 'pack/map.pack')) continue
      const source = filePath(root, file)
      if (fs.lstatSync(source).nlink !== 1) throw Error('Linked template entry: ' + file)
      const output = path.join(stage, file)
      const dir = path.dirname(output)
      if (fs.realpathSync(dir) !== dir) throw Error('Linked destination: ' + file)
      fs.copyFileSync(source, output, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE)
    }
    if (landscape) generate(stage, landscape)
    workspace = new Workspace(stage, template.revision, desktop?.backups)
    const project = workspace.project(desktop?.login)
    const build = new MapBuild(stage, workspace.revision)
    for (let i = 0; i < project.maps.length; i += 32) {
      await check()
      build.run(project.maps.slice(i, i + 32))
    }
    await check()
    destination(root, parent, name)
    publish(stage, target)
    workspace.root = project.root = target
    return { workspace, project }
  } catch (e) {
    workspace?.index.close()
    if (owned()) fs.rmSync(stage, { recursive: true, force: true })
    throw e
  }
}
