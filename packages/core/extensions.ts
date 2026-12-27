import fs from 'node:fs'
import path from 'node:path'
import { sourceProfiles } from '../revisions/index.ts'
import { withStagedFile } from './files.ts'

export type Inspector = {
  version: 1
  id: string
  name: string
  revisions: number[]
  target: 'npc' | 'obj'
  groups: { name: string; fields: { name: string; control: 'field' }[] }[]
}
export type Extension = { enabled: boolean; manifest: Inspector }
export type Extensions = { entries: Extension[]; warnings: string[] }
export type ExtensionChange = { kind: 'enable' | 'disable' | 'remove'; id: string }
const limit = 64 * 1024

function id(value: string) {
  if (
    typeof value !== 'string' ||
    !/^[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)*$/.test(value) ||
    value.length > 64 ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/.test(value)
  )
    throw Error('Invalid extension ID.')
  return value
}
function label(value: string) {
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    !value ||
    value.length > 60 ||
    /[\u0000-\u001f]/.test(value)
  )
    throw Error('Use a display name of 1–60 characters.')
}
function keys(value: unknown, allowed: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw Error('Unknown extension entry.')
}

export function inspector(manifest: Inspector) {
  keys(manifest, ['version', 'id', 'name', 'target', 'revisions', 'groups'])
  if (manifest.version !== 1) throw Error('Unsupported extension version. Expected version 1.')
  id(manifest.id)
  label(manifest.name)
  if (!['npc', 'obj'].includes(manifest.target)) throw Error('Expected an NPC or item inspector.')
  if (
    !Array.isArray(manifest.revisions) ||
    !manifest.revisions.length ||
    manifest.revisions.some((r) => !sourceProfiles.some((p) => p.revision === r))
  )
    throw Error('Unsupported extension revisions.')
  if (!Array.isArray(manifest.groups) || !manifest.groups.length || manifest.groups.length > 16)
    throw Error('Expected 1–16 inspector groups.')
  const seen = new Set<string>()
  for (const group of manifest.groups) {
    keys(group, ['name', 'fields'])
    label(group.name)
    if (!Array.isArray(group.fields) || !group.fields.length || group.fields.length > 32)
      throw Error('Expected 1–32 fields in each group.')
    for (const field of group.fields) {
      keys(field, ['name', 'control'])
      if (field.control !== 'field') throw Error('Unknown extension control. Use field.')
      if (typeof field.name !== 'string' || !/^\w{1,64}$/.test(field.name) || seen.has(field.name))
        throw Error('Invalid or duplicate field. Repeated rows appear automatically.')
      seen.add(field.name)
    }
  }
  return manifest
}

function read(file: string, max = limit) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || !file.toLowerCase().endsWith('.json') || stat.size > max)
    throw Error('Select a local JSON manifest of at most 64 KiB.')
  const bytes = fs.readFileSync(file)
  const text = bytes.toString()
  if (bytes.length > max || !Buffer.from(text).equals(bytes)) throw Error('Expected UTF-8 JSON.')
  try {
    return JSON.parse(text)
  } catch {
    throw Error('Invalid extension JSON.')
  }
}
function stored(file: string) {
  const entry = read(file, limit + 1024)
  keys(entry, ['manifest', 'enabled'])
  const manifest = inspector(entry.manifest)
  if (path.basename(file) !== manifest.id + '.json' || typeof entry.enabled !== 'boolean')
    throw Error('Damaged extension.')
  return { manifest, enabled: entry.enabled as boolean }
}
function directory(folder: string) {
  fs.mkdirSync(folder, { recursive: true })
  if (fs.realpathSync(folder) !== folder) throw Error('Linked extension directory.')
}

export function extensions(folder: string): Extensions {
  const result: Extensions = { entries: [], warnings: [] }
  if (!fs.existsSync(folder)) return result
  directory(folder)
  for (const name of fs.readdirSync(folder).sort()) {
    if (!name.endsWith('.json')) continue
    try {
      result.entries.push(stored(path.join(folder, name)))
    } catch (e) {
      result.warnings.push('Skipped ' + name + ' · ' + (e as Error).message)
    }
  }
  return result
}

export function installExtension(folder: string, file: string, revision: number) {
  const manifest = inspector(read(file))
  if (!manifest.revisions.includes(revision))
    throw Error('This inspector is incompatible with revision ' + revision + '.')
  directory(folder)
  const target = path.join(folder, manifest.id + '.json')
  if (fs.existsSync(target)) throw Error('This extension ID is already installed.')
  withStagedFile(
    target,
    JSON.stringify({ manifest, enabled: true }),
    (tmp) => fs.linkSync(tmp, target),
    0o600,
  )
  return extensions(folder)
}
export function editExtension(folder: string, change: ExtensionChange) {
  directory(folder)
  const file = path.join(folder, id(change.id) + '.json')
  if (change.kind === 'remove') fs.unlinkSync(file)
  else {
    if (change.kind !== 'enable' && change.kind !== 'disable') throw Error('Invalid extension action.')
    const entry = stored(file)
    entry.enabled = change.kind === 'enable'
    withStagedFile(file, JSON.stringify(entry), (tmp) => fs.renameSync(tmp, file), 0o600)
  }
  return extensions(folder)
}
