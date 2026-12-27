import path from 'node:path'
import fs from 'node:fs'
import type { Project, Patch } from './api.ts'
import type { Workspace } from './project.ts'
import { npcSounds, type ArtDraft, type ArtReview } from './art.ts'
import {
  assetTarget,
  creationTarget,
  filePath,
  readAsset,
  readText,
  walk,
  type BinaryPatch,
} from './files.ts'
import { encodeMesh, editableMesh, parseObj, rigMesh } from '../formats/mesh.ts'
import { rigCoverage, rigParts, rigSet } from '../formats/rig.ts'
import { decodeModel } from '../formats/model.ts'
import { encodeSet } from '../formats/animation.ts'
import { keyframe, timeline } from '../formats/timeline.ts'
import { record, setField } from '../formats/records.ts'
import { modelNames, sourceDefinitions, suffixes, type Definition } from '../formats/definitions.ts'
import { integer } from '../formats/legacy.ts'
import { parseIds } from '../packer/build.ts'
import { readSynth } from '../formats/synth.ts'
import { readMidi } from '../formats/midi.ts'
import { orderIds } from './media.ts'
import { preparePixels } from './images.ts'

export type ArtBatch = {
  asset: BinaryPatch
  patches: Patch[]
  details: string[]
  inputs: Map<string, string | Uint8Array | undefined>
  palette?: ArtReview['palette']
}

function append(file: string, before: string, rows: string[]): Patch {
  const nl = before.includes('\r\n') ? '\r\n' : '\n'
  const after = before + (before && !before.endsWith('\n') ? nl : '') + rows.join(nl) + nl
  if (Buffer.byteLength(after) > 16 * 1024 * 1024) throw Error('Source file too large.')
  return { file, before, after }
}

function register(root: string, patches: Patch[], kind: string, symbols: string[], max = 32766) {
  const file = 'pack/' + kind + '.pack'
  const before = readText(root, file)
  const ids = parseIds(before, kind)
  const used = new Set([...ids.keys()].map((s) => s.toLowerCase()))
  let start = 0
  for (const id of ids.values()) start = Math.max(start, id + 1)
  if (start + symbols.length - 1 > max) throw Error('No free ' + kind + ' IDs at the end of the pack.')
  patches.push(
    append(
      file,
      before,
      symbols.map((name, i) => {
        if (used.has(name)) throw Error(name + ' is already registered in ' + file + '.')
        used.add(name)
        return start + i + '=' + name
      }),
    ),
  )
  return start
}

function uniqueFile(root: string, dirs: string[], symbol: string, ext: string) {
  const name = symbol + ext
  for (const dir of dirs)
    if (walk(root, dir).some((f) => path.basename(f).toLowerCase() === name))
      throw Error('Duplicate basename ' + name + ' in ' + dir + '.')
}

function checkFamilies(root: string, symbol: string) {
  const families = [...suffixes, '_8']
    .filter((s) => symbol.endsWith(s))
    .map((s) => symbol.slice(0, symbol.length - s.length))
  // A new suffix can change an existing scenery shape without any .loc edits.
  for (const file of walk(root, 'scripts')) {
    if (!file.endsWith('.loc')) continue
    const text = readText(root, file)
    if (!families.some((name) => text.includes(name))) continue
    for (const d of sourceDefinitions.read(text, file, new Map())) {
      if (
        Object.entries(d.fields).some(
          ([k, v]) => /^model\d*$/.test(k) && v.split('\n').some((name) => families.includes(name)),
        )
      )
        throw Error(
          'That name would change the scenery model family used by ' + d.symbol + '. Choose another symbol.',
        )
    }
  }
}

function sourceRecord(ws: Workspace, d: Definition) {
  const text = readText(ws.root, d.file)
  if (ws.index.prepare('SELECT body FROM sources WHERE file=?').get(d.file)?.body !== text)
    throw Error(d.file + ' changed outside LostEngine. Reload first.')
  const section = record(text, d.line)
  if (section?.symbol !== d.symbol) throw Error('Source section moved. Reload first.')
  return { text, section }
}

export async function prepareArt(ws: Workspace, project: Project, draft: ArtDraft): Promise<ArtBatch> {
  const { root } = ws
  if (ws.revision !== 289) throw Error('Art editing requires revision 289.')
  const { kind, symbol } = draft
  const patches: Patch[] = [],
    details: string[] = []
  const inputs: ArtBatch['inputs'] = new Map()
  if (kind === 'texture' || kind === 'sprite') {
    const { asset, sheet, preview, meta, metadata } = await preparePixels(root, draft)
    inputs.set(meta, metadata)
    if (kind === 'texture') inputs.set('pack/texture.pack', readText(root, 'pack/texture.pack'))
    const l = sheet.layout
    details.push(
      (kind === 'texture'
        ? 'Texture ID ' + sheet.id
        : 'Frame ' + draft.frame + ' of ' + l.count + ' (zero-based)') +
        ' · ' +
        l.width +
        ' × ' +
        l.height +
        ' · ' +
        preview.changed +
        ' changed pixels',
    )
    return { asset, patches, details, inputs, palette: preview }
  }
  if (
    typeof symbol !== 'string' ||
    !/^[a-z][a-z0-9_]{0,39}$/.test(symbol) ||
    /^(con|prn|aux|nul|com\d|lpt\d)$/.test(symbol)
  )
    throw Error(
      'Use up to 40 lowercase letters, numbers and underscores, starting with a letter. Avoid device names.',
    )
  let asset: BinaryPatch
  const registrations: { kind: string; symbol: string; id: number }[] = []
  function one(kind: string, symbol: string) {
    const entries = project.catalog[kind]?.filter((d) => d.symbol === symbol) ?? []
    if (entries.length !== 1) throw Error('Expected one ' + kind + ' named ' + symbol + '.')
    // Parameters are defined in sources without a param.pack in revision 289.
    if (kind !== 'param') registrations.push(entries[0])
    return entries[0]
  }
  function original(type: 'model' | 'animset', name: string) {
    const d = one(type, name)
    const bytes = type === 'model' ? project.models[name] : project.animations[name]
    if (!readAsset(filePath(root, d.file)).equals(bytes)) throw Error(d.file + ' changed outside LostEngine.')
    inputs.set(d.file, bytes)
    return bytes
  }
  if (kind === 'import' || kind === 'mesh' || kind === 'rig') {
    uniqueFile(root, ['models'], symbol, '.ob2')
    const id = register(root, patches, 'model', [symbol])
    checkFamilies(root, symbol)
    const file = 'models/' + symbol + '.ob2'
    if (kind === 'rig') {
      const { model, mesh } = rigMesh(original('model', draft.from))
      const set = rigSet(original('animset', draft.set))
      const parts = rigParts(model, draft.from, draft.parts, (name) => original('model', name))
      if (!Array.isArray(draft.labels)) throw Error('Expected one label per vertex.')
      const bytes = encodeMesh(mesh, undefined, draft.labels)
      const { counts, outside, missing, merged } = rigCoverage(set, parts, draft.labels)
      if (counts.size === outside.length) throw Error('No labels match the selected skeleton.')
      const saved = rigMesh(bytes)
      if (
        JSON.stringify(saved.mesh) !== JSON.stringify(mesh) ||
        draft.labels.some((id, i) => saved.model.labels[i] !== id)
      )
        throw Error('Label copy failed verification.')
      asset = { file, after: bytes }
      details.push(
        'Model ID ' + id + ' · ' + model.vertices.length + ' vertices · ' + counts.size + ' distinct labels',
        'Copy of ' +
          draft.from +
          ' · Only vertex assignments change. Definitions and animations stay linked.',
        'Preview only · ' + [draft.set, ...draft.parts].join(', '),
      )
      if (merged) details.push('Shared or unused vertices in the combined preview · ' + merged)
      if (outside.length) details.push('Stationary labels outside this set · ' + outside.join(', '))
      if (missing.length) details.push('Skeleton labels absent from the preview · ' + missing.join(', '))
    } else {
      const mesh = kind === 'import' ? parseObj(draft.text, draft.options) : draft.mesh
      if (kind === 'mesh') {
        const base = editableMesh(original('model', draft.from))
        if (
          mesh.priority !== base.priority ||
          mesh.vertices.length !== base.vertices.length ||
          mesh.faces.length !== base.faces.length ||
          mesh.faces.some(
            ({ a, b, c }, i) => a !== base.faces[i].a || b !== base.faces[i].b || c !== base.faces[i].c,
          )
        )
          throw Error('A mesh copy must keep the original topology and priority.')
      }
      const bytes = encodeMesh(mesh)
      editableMesh(bytes)
      asset = { file, after: bytes }
      details.push(
        'Model ID ' + id + ' · ' + mesh.vertices.length + ' vertices · ' + mesh.faces.length + ' faces',
        'Static OB2 · Existing definitions stay linked to their current models.',
      )
    }
  } else if (kind === 'motion') {
    const { sequence, target, keys } = draft
    if (!['npc', 'loc', 'spotanim'].includes(target.kind))
      throw Error('Choose a model linked to the sequence.')
    const seq = one('seq', sequence)
    const actor = one(target.kind, target.symbol)
    for (const d of [seq, actor]) inputs.set(d.file, sourceRecord(ws, d).text)
    const motion = timeline(seq, project.animations, project.animationIds)
    motion.keys.forEach(({ frame }, i) =>
      registrations.push({ kind: 'anim', symbol: seq.fields['frame' + (i + 1)], id: frame }),
    )
    original('animset', motion.name)
    const labels = new Set<number>()
    for (const name of modelNames(actor, 10, new Set(Object.keys(project.models)))) {
      const model = decodeModel(original('model', name))
      for (const label of model.labels) labels.add(label)
    }
    if (!motion.set.skeleton.some((b) => b.type !== 0 && b.labels.some((l) => labels.has(l))))
      throw Error('No compatible vertex labels on this model.')
    integer(keys.length, 1, 255, 'Sequence length')
    uniqueFile(root, ['models'], symbol, '.anim')
    const file = 'scripts/general/configs/motion_' + symbol + '.seq'
    creationTarget(root, file)
    for (const path of walk(root, 'scripts').filter((f) => f.endsWith('.seq')))
      if (
        sourceDefinitions
          .read(readText(root, path), path, new Map())
          .some((d) => d.symbol.toLowerCase() === symbol)
      )
        throw Error('Sequence already exists.')
    const setId = register(root, patches, 'animset', [symbol])
    const names = keys.map((_, i) => symbol + '_pose_' + (i + 1))
    const start = register(root, patches, 'anim', names, 32767)
    const seqId = register(root, patches, 'seq', [symbol])
    // The on-demand version list maps embedded IDs, even for frames missing from anim.pack.
    for (const file of walk(root, 'models').filter((f) => f.endsWith('.anim'))) {
      const data = readAsset(filePath(root, file))
      const count = data.readUInt16BE(0)
      for (let i = 0; i < count; i++) {
        const id = data.readUInt16BE(2 + 3 * i)
        if (id >= start && id < start + keys.length)
          throw Error('Frame ID ' + id + ' already occurs in ' + file + '.')
      }
    }
    const rows = ['[' + symbol + ']']
    const frames = keys.map((key, i) => {
      const frame = keyframe(motion.set, key, labels)
      rows.push('frame' + (i + 1) + '=' + names[i])
      if (key.override) rows.push('delay' + (i + 1) + '=' + key.override)
      return { ...frame, id: start + i }
    })
    asset = {
      file: 'models/' + symbol + '.anim',
      after: encodeSet({ skeleton: motion.set.skeleton, frames }),
    }
    patches.push({ file, before: '', create: true, after: rows.join('\n') + '\n' })
    details.push(
      'Set ' + setId + ' · frames ' + start + '–' + (start + keys.length - 1) + ' · sequence ' + seqId,
      'Based on ' + sequence + ' · Original links remain unchanged.',
    )
  } else if (kind === 'synth') {
    const { duration, tones } = readSynth(draft.bytes)
    uniqueFile(root, ['synth'], symbol, '.synth')
    const id = register(root, patches, 'synth', [symbol], 999)
    const file = 'pack/synth.order',
      before = readText(root, file)
    const order = orderIds(before)
    if (order.includes(id) || new Set(order).size !== order.length)
      throw Error('Conflicting synth packing order.')
    patches.push(append(file, before, [String(id)]))
    asset = { file: 'synth/' + symbol + '.synth', after: draft.bytes }
    details.push(
      'Sound ID ' +
        id +
        ' · order ' +
        (order.length + 1) +
        ' · ' +
        tones.length +
        ' tones · ' +
        duration +
        ' s',
    )
    if (draft.npc) {
      const { parameter } = draft.npc
      if (!npcSounds.includes(parameter)) throw Error('Choose a known combat sound parameter.')
      const schema = one('param', parameter)
      if (schema.fields.type !== 'synth') throw Error('Expected a synth parameter.')
      inputs.set(schema.file, sourceRecord(ws, schema).text)
      const d = one('npc', draft.npc.symbol)
      const { text, section } = sourceRecord(ws, d)
      const rows = section.fields.filter(
        (f) => f.name === 'param' && f.value.split(',')[0].trim() === parameter,
      )
      if (rows.length > 1) throw Error('Ambiguous NPC sound parameter.')
      const prefix = rows[0]?.value.match(/^[^,]+,\s*/)?.[0] ?? parameter + ','
      patches.push({
        file: d.file,
        before: text,
        after: setField(text, d.line, 'param', prefix + symbol, rows[0]),
      })
      details.push('Every spawn of ' + d.symbol + ' will use this ' + parameter + '.')
    }
  } else if (kind === 'midi') {
    const { duration, tracks } = readMidi(draft.bytes)
    if (!['song', 'jingle'].includes(draft.category)) throw Error('Choose a song or jingle.')
    uniqueFile(root, ['songs', 'jingles'], symbol, '.mid')
    const id = register(root, patches, 'midi', [symbol])
    asset = { file: draft.category + 's/' + symbol + '.mid', after: draft.bytes }
    details.push(
      'MIDI ID ' + id + ' · ' + tracks + ' tracks · ' + duration.toFixed(2) + ' s',
      'Registration does not add an area trigger.',
    )
  } else throw Error('Unsupported art operation.')
  // Check the IDs used for the preview against the same pack snapshots that
  // will be written or verified. Never reuse an out-of-date skeleton mapping.
  const packs = new Map<string, Map<string, number>>()
  for (const { kind, symbol, id } of registrations) {
    const file = 'pack/' + kind + '.pack'
    if (!packs.has(kind)) {
      const patch = patches.find((p) => p.file === file)
      const text = patch?.before ?? readText(root, file)
      if (!patch) inputs.set(file, text)
      packs.set(kind, parseIds(text, kind))
    }
    if (id < 0 || packs.get(kind)!.get(symbol) !== id)
      throw Error('Registration for ' + symbol + ' changed or is missing in ' + file + '. Reload first.')
  }
  assetTarget(root, asset.file)
  return { asset, patches, details, inputs }
}

export function verifyAssets(root: string, batch: ArtBatch) {
  if (!readAsset(filePath(root, batch.asset.file)).equals(batch.asset.after))
    throw Error('Asset changed during save.')
  for (const [file, value] of batch.inputs) {
    const same =
      value === undefined
        ? !fs.existsSync(path.join(root, file))
        : typeof value === 'string'
          ? readText(root, file) === value
          : readAsset(filePath(root, file)).equals(value)
    if (!same) throw Error(file + ' changed during save.')
  }
}
