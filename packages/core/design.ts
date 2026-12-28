import fs from 'node:fs'
import path from 'node:path'
import { sourceDefinitions, type Catalog, type Definition } from '../formats/definitions.ts'
import { maskComments } from '../formats/dialogue.ts'
import type { Point } from '../formats/map.ts'
import { parseIds } from '../packer/build.ts'
import { maxDefinitionId } from '../revisions/index.ts'
import type { Patch } from './api.ts'
import { creationTarget, filePath, readAsset, readText, walk } from './files.ts'
import { coord } from './gameplay.ts'
import type { NpcHandler } from '../formats/npc.ts'

export function allocate(root: string, kind: string, symbols: string[], patches: Patch[]) {
  const file = 'pack/' + kind + '.pack'
  const before = readText(root, file)
  const pack = parseIds(before, kind)
  const id = Math.max(-1, ...pack.values()) + 1
  if (id + symbols.length - 1 > maxDefinitionId(kind)) throw Error('No available ' + kind + ' IDs.')
  if (symbols.some((s) => pack.has(s))) throw Error('A ' + kind + ' symbol is already registered.')
  const nl = before.includes('\r\n') ? '\r\n' : '\n'
  patches.push({
    file,
    before,
    after:
      before +
      (before && !before.endsWith('\n') ? nl : '') +
      symbols.map((s, i) => id + i + '=' + s + nl).join(''),
  })
  return id
}

// The arrival squares are recorded in the generated route, outside the JM2.
export function checkTravelArrival(file: string, clean: string, points: Point[]) {
  if (!points.length || !file.startsWith('scripts/general/scripts/travel_')) return
  const code = clean.replace(/"(?:\\[^\n]|[^"\\\n])*"/g, ' ')
  for (const [, dest] of code.matchAll(/\$dest\s*=\s*(\d+_\d+_\d+_\d+_\d+)\s*;/g)) {
    if (points.some((p) => coord(p) === dest))
      throw Error('A travel route already uses this arrival tile. Choose another tile. See ' + file)
  }
}

// Re-scan on review and on save. Keep exact snapshots only of files the
// generated design depends on, and never trust renderer-supplied paths.
export function designSources(
  root: string,
  kinds: string[],
  symbol: string,
  variables: string[],
  helpers: string[],
  points: Point[] = [],
) {
  const inputs = new Map<string, string | Uint8Array>()
  const catalog: Catalog = Object.create(null)
  const handlers: NpcHandler[] = []
  const texts = new Map<string, string>()
  const constants = new Map<string, { value: string; file: string }[]>()
  const packs = new Map<string, Map<string, number>>()
  function pack(kind: string) {
    if (!packs.has(kind)) {
      const file = 'pack/' + kind + '.pack'
      const text = readText(root, file)
      inputs.set(file, text)
      packs.set(kind, parseIds(text, kind))
    }
    return packs.get(kind)!
  }
  const varKinds = ['varn', 'vars', 'varbit', 'varp']
  for (const kind of varKinds) {
    if (!fs.existsSync(path.join(root, 'pack', kind + '.pack'))) continue
    const ids = pack(kind)
    if (variables.some((v) => ids.has(v))) throw Error('Variable already registered in ' + kind + '.pack.')
  }
  const reserved = new Set([symbol, ...variables, ...helpers])
  const extensions = new Set(['rs2', 'constant', ...kinds, ...varKinds])
  for (const file of walk(root, 'scripts')) {
    const kind = file.split('.').at(-1)!
    if (!extensions.has(kind)) continue
    const text = readText(root, file)
    texts.set(file, text)
    if (kind === 'rs2') {
      const clean = maskComments(text)
      if (clean === undefined) throw Error('Check quotes and comments in ' + file)
      checkTravelArrival(file, clean, points)
      clean.split('\n').forEach((row, i) => {
        const m = /^\s*\[\s*(\w+)\s*,\s*([^\]]+?)\s*\]/.exec(row)
        if (!m) return
        const [, trigger, target] = m
        if (reserved.has(target)) throw Error('Conflicting handler in ' + file + ' for ' + target)
        handlers.push({ trigger, target, file, line: i + 1 })
      })
    } else if (kind === 'constant') {
      for (const [, key, value] of text.matchAll(/^\s*\^(\w+)\s*=\s*([^\s;/]+)/gm)) {
        const entries = constants.get(key) ?? []
        entries.push({ file, value })
        constants.set(key, entries)
      }
    } else {
      const names = kind === 'param' || varKinds.includes(kind) ? (packs.get(kind) ?? new Map()) : pack(kind)
      for (const d of sourceDefinitions.read(text, file, names)) {
        if (reserved.has(d.symbol)) throw Error(d.symbol + ' already declared in ' + file)
        ;(catalog[kind] ??= []).push(d)
      }
    }
  }
  function linked<T extends { file: string }>(entry: T) {
    inputs.set(entry.file, texts.get(entry.file)!)
    return entry
  }
  function definition(kind: string, name: string): Definition {
    const matches = catalog[kind]?.filter((d) => d.symbol === name)
    if (matches?.length !== 1 || ((packs.has(kind) || kind === 'varp') && matches[0].id < 0))
      throw Error('Missing or ambiguous ' + kind + ' ' + name)
    return linked(matches[0])
  }
  function constant(name: string) {
    const entries = constants.get(name)
    if (entries?.length !== 1) throw Error('Missing or ambiguous constant ^' + name)
    return linked(entries[0]).value
  }
  function handler(trigger: string, target: string) {
    const found = handlers.filter((h) => h.trigger === trigger && h.target === target)
    if (found.length !== 1) throw Error('Missing or ambiguous [' + trigger + ',' + target + ']')
    return linked(found[0])
  }
  function asset(file: string) {
    const bytes = readAsset(filePath(root, file))
    inputs.set(file, bytes)
    return bytes
  }
  function config(patches: Patch[], kind: string, after: string) {
    const file = 'scripts/general/configs/' + symbol + '.' + kind
    creationTarget(root, file)
    if (Buffer.byteLength(after) > 16 * 1024 * 1024) throw Error('Generated file too large.')
    patches.push({ file, before: '', create: true, after })
  }
  return { inputs, pack, handlers, definition, constant, handler, asset, config, catalog }
}
