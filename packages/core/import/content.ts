import path from 'node:path'
import fs from 'node:fs'
import { check, problem } from '../../cache/checks.ts'
import { sourceDefinitions } from '../../formats/definitions.ts'
import { convertSynth } from '../../formats/synth.ts'
import { pngFrames } from '../../formats/import/graphic.ts'
import { readBase225, readFrame225, type PackedFrame } from '../../formats/import/animation.ts'
import type { Component } from '../../formats/import/panel.ts'
import { parseIds } from '../../packer/build.ts'
import { readText, readAsset, walk, filePath } from '../files.ts'
import { checkPng } from '../images.ts'
import { fingerprint } from '../backups.ts'
import { layers } from './maps.ts'
import type { AssetKind } from './api.ts'
import { definitions, safeValue } from './fields.ts'
import {
  Catalog,
  Progress,
  chunks,
  background,
  animation,
  definition,
  frameGroup,
  graphic,
  model,
  packFor,
  sound,
  type Entry,
} from './catalog.ts'

const staticFields = new Set(
  (
    'type layer x y width height scroll hide trans fill text activetext font center shadowed ' +
    'colour activecolour overcolour activeovercolour graphic activegraphic model activemodel anim activeanim zoom xan yan'
  ).split(' '),
)
export function widgets(components: Component[], issue?: string) {
  const byName = new Map(components.map((c) => [c.name, c.fields]))
  let error = issue
  if (!components.length || byName.size !== components.length) error ??= 'Missing or duplicate widgets'
  for (const { name, fields } of components) {
    if (
      !/^\w+$/.test(name) ||
      !['layer', 'rect', 'text', 'graphic', 'model'].includes(fields.type) ||
      Object.entries(fields).some(([k, v]) => !staticFields.has(k) || !safeValue(v))
    )
      error ??= 'Only static interface components can be copied'
    let parent = fields.layer,
      depth = 0
    while (parent) {
      const layer = byName.get(parent)
      if (!layer || layer.type !== 'layer' || ++depth > 64) {
        error ??= 'Unresolved interface parent or cycle'
        break
      }
      parent = layer.layer
    }
  }
  return {
    components,
    error,
    digest: fingerprint(JSON.stringify(components)),
    stats: { Components: String(components.length) },
  }
}

function frames225(c: Catalog, root: string, files: string[]) {
  const bases = new Map<number, Buffer>()
  const group = new Map<number, PackedFrame[]>()
  const bySymbol = c.packs.get('base')!
  for (const file of files.filter((f) => f.endsWith('.base'))) {
    const symbol = path.basename(file, '.base')
    const id = bySymbol?.get(symbol)
    if (id === undefined) continue
    try {
      bases.set(id, readBase225(readAsset(filePath(root, file))))
      c.paths.set('base:' + id, file)
    } catch (e) {
      c.add({ kind: 'animset', id: String(id), symbol, file, error: problem(e), unreadable: true })
    }
  }
  for (const file of files.filter((f) => f.endsWith('.frame'))) {
    const symbol = path.basename(file, '.frame')
    try {
      const bytes = readAsset(filePath(root, file))
      const frame = readFrame225(bytes, bases)
      check(c.packs.get('anim')?.get(symbol) === frame.id, 'Frame ID does not match anim.pack')
      const base = bytes.readUInt16BE(2)
      const frames = group.get(base) ?? []
      frames.push(frame)
      c.paths.set('anim:' + frame.id, file)
      group.set(base, frames)
    } catch (e) {
      c.add({ kind: 'animset', id: 'frame/' + symbol, file, error: problem(e), unreadable: true })
    }
  }
  for (const [symbol, base] of bySymbol ?? []) {
    const frames = group.get(base)
    if (frames)
      for (const [i, chunk] of chunks(frames.sort((a, b) => a.id - b.id)).entries()) {
        const suffix = i ? '_' + i : ''
        c.attempt(
          {
            kind: 'animset',
            symbol: symbol + suffix,
            id: String(base) + suffix,
            base,
            file: c.paths.get('base:' + base),
          },
          () => frameGroup(chunk),
        )
      }
  }
}

async function binary(c: Catalog, root: string, file: string, kind: AssetKind) {
  const symbol = path.parse(file).name
  const number = c.packs.get(packFor(kind))?.get(symbol)
  const info: Entry = {
    kind,
    symbol,
    id: kind === 'font' ? symbol.replace(/_full$/, '') : String(number ?? symbol),
    file,
  }
  try {
    const bytes = readAsset(filePath(root, file))
    info.size = bytes.length
    if (kind === 'texture' || kind === 'sprite' || kind === 'font' || kind === 'title') {
      checkPng(bytes)
      const meta = path.posix.dirname(file) + '/meta/' + symbol + '.opt'
      const options = fs.existsSync(path.join(root, meta)) ? readText(root, meta) : undefined
      const image = await pngFrames(bytes, options)
      c.add({ ...info, ...graphic(kind, () => image), bytes })
    } else if (kind === 'model') c.add({ ...info, ...model(bytes) })
    else if (kind === 'animset') c.add({ ...info, ...animation(bytes), base: number })
    else
      c.add({
        ...info,
        ...sound(kind, kind === 'synth' && +c.profile < 274 ? Buffer.from(convertSynth(bytes, true)) : bytes),
      })
  } catch (e) {
    c.add({ ...info, error: problem(e), unreadable: true })
  }
}

function configs(c: Catalog, root: string, file: string, kind: AssetKind) {
  const ids = c.packs.get(kind) ?? new Map<string, number>()
  const text = readText(root, file)
  const list = sourceDefinitions.read(text, file, ids)
  if (kind === 'interface') {
    const symbol = path.basename(file, '.if')
    const header = sourceDefinitions.read('[root]\n' + text.split('[')[0], file, ids)[0]
    const components = list.map((d) => ({ name: d.symbol, fields: d.fields }))
    const error = Object.keys(header.fields).length ? 'Custom interface root' : undefined
    c.add({ kind, file, symbol, id: String(ids.get(symbol) ?? symbol), ...widgets(components, error) })
    return
  }
  for (const d of list) {
    // Some upstream items repeat the same inventory model on either side
    // of the recolours. Only collapse identical bindings for this scalar.
    if (kind === 'obj' && d.fields.model?.includes('\n')) {
      const names = d.fields.model.split('\n')
      if (names.every((n) => n === names[0])) d.fields.model = names[0]
    }
    const entry = definition(kind, d.fields)
    if (d.fields.multiloc || d.fields.multinpc || d.fields.multivar)
      entry.error = 'Variable-driven variants require a manual port'
    if (kind === 'obj' && (d.fields.certlink || d.fields.certtemplate || d.symbol.startsWith('cert_')))
      entry.error = 'Certificate requires server-side links'
    c.add({ ...entry, kind, id: d.id < 0 ? d.symbol : String(d.id), symbol: d.symbol, file, line: d.line })
  }
}

// Revisions 225 and 245.2 reserve multiple unused widget IDs as "null:null".
// Give those rows distinct internal keys while leaving the actual pack untouched.
export function packIds(text: string, kind: string) {
  return parseIds(
    kind === 'interface' ? text.replace(/^(\d+)=null:null(?=\r?$)/gm, '$1=null:null#$1') : text,
    kind,
  )
}

export async function content(root: string, revision: number, progress: Progress) {
  const c = new Catalog(String(revision), true)
  await progress.tick('Reading Content ' + revision, 0, undefined, true)
  for (const k of [
    ...definitions,
    'base',
    'model',
    'animset',
    'anim',
    'interface',
    'synth',
    'midi',
    'texture',
    'map',
  ]) {
    const file = 'pack/' + k + '.pack'
    if (fs.existsSync(path.join(root, file))) c.packs.set(k, packIds(readText(root, file), k))
  }
  check(c.packs.has('model'), 'Select a Lost City Content folder with pack/model.pack.')
  const models = walk(root, 'models')
  if (revision === 225) frames225(c, root, models)
  const sources: [string[], AssetKind, string][] = [
    [models, 'model', '.ob2'],
    [models, 'animset', '.anim'],
    [walk(root, 'textures'), 'texture', '.png'],
    [walk(root, 'title'), 'title', '.png'],
    [walk(root, 'fonts'), 'font', '.png'],
    [walk(root, 'sprites'), 'sprite', '.png'],
    [walk(root, 'synth'), 'synth', '.synth'],
    [walk(root, 'songs'), 'song', '.mid'],
    [walk(root, 'jingles'), 'jingle', '.mid'],
  ]
  for (const [files, kind, ext] of sources)
    for (const file of files)
      if (file.endsWith(ext)) {
        if (!(c.items.size % 32)) await progress.tick('Reading Content ' + revision, c.items.size)
        await binary(c, root, file, kind)
      }
  if (fs.existsSync(path.join(root, 'binary/title.jpg')))
    await background(c, readAsset(filePath(root, 'binary/title.jpg')), 'binary/title.jpg')
  for (const file of walk(root, 'scripts')) {
    const ext = path.extname(file).slice(1)
    const kind = ext === 'if' ? 'interface' : definitions.find((k) => k === ext)
    if (kind) {
      await progress.tick('Reading definitions', c.items.size)
      configs(c, root, file, kind)
    }
  }
  const maps = walk(root, 'maps').filter((file) => /^maps\/m\d+_\d+\.jm2$/.test(file))
  for (const [i, file] of maps.entries()) {
    await progress.tick('Reading maps', i, maps.length)
    const id = path.basename(file, '.jm2')
    c.attempt({ kind: 'map', id, symbol: id, file }, () => layers(id, readText(root, file), c.profile))
  }
  return c
}
