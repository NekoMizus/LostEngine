import { check, problem } from '../../cache/checks.ts'
import { playback, readSet, type AnimationSet, type Frame } from '../../formats/animation.ts'
import { toPng } from '../../formats/import/graphic.ts'
import { rgbOf } from '../../formats/import/palette.ts'
import { paintModel } from '../../formats/import/model.ts'
import type { Fields } from '../../formats/import/config.ts'
import { readSynth } from '../../formats/synth.ts'
import { readMidi } from '../../formats/midi.ts'
import { key, label, title, type Asset, type Catalog } from './catalog.ts'
import { mapKey, type Layers } from './maps.ts'
import { copyIssue, updateIssue } from './matching.ts'
import type { Selection } from './selection.ts'
import { bodyParts, subjectFor } from './motion.ts'
import type { AssetDetail, AssetView, LinkRow } from './api.ts'

type MapData = NonNullable<AssetView['map']>
function mapImage(c: Catalog, layers: Layers): MapData {
  const colors = new Uint32Array(16384)
  const tiles = new Uint32Array(16384)
  const floors = new Uint32Array(16384)
  const locs: MapData['locs'] = new Map()
  const spawns: MapData['spawns'] = new Map()
  layers.read({
    tile: (k, t) => {
      const floor = c.items.get(mapKey(layers.js5, t.o ? 'overlay' : 'underlay', (t.o || t.u) - 1))
      const rgb = Number(floor?.fields?.colour)
      colors[k] = isFinite(rgb) && rgb !== 0xff00ff ? rgb : floor?.fields?.texture ? 0x7e98a9 : 0x394858
      tiles[k] = (t.h << 24) | (t.shape << 16) | (t.rotation << 8) | t.flags
      floors[k] = (t.u << 16) | t.o
    },
    loc: (k, id, shape, angle) => {
      if (!locs.has(k)) locs.set(k, [])
      locs.get(k)!.push({ id, shape, angle })
    },
    spawn: (k, kind, id, count) => {
      if (!spawns.has(k)) spawns.set(k, [])
      spawns.get(k)!.push({ id, kind, count })
    },
  })
  return { colors, tiles, floors, locs, spawns }
}

// Highlight only layers present in the source. Compare all placements on a
// tile, including wall orientations, floor shapes and item stack sizes.
function differences(s: Selection, current: Asset, layers: Layers, a: MapData, b: MapData) {
  const changes = new Uint8Array(16384)
  const binding = s.mapResolver(current)
  const resolve = (kind: Parameters<typeof mapKey>[1], n: number) => binding(mapKey(layers.js5, kind, n)) ?? n
  const floors = (kind: 'underlay' | 'overlay', n: number) => {
    if (!n) return 0
    const id = resolve(kind, n - 1)
    return id < 0 ? -1 : id + 1
  }
  for (let k = 0; k < changes.length; k++) {
    if (
      layers.summary.MAP &&
      (a.tiles[k] !== b.tiles[k] ||
        floors('underlay', a.floors[k] >>> 16) !== b.floors[k] >>> 16 ||
        floors('overlay', a.floors[k] & 65535) !== (b.floors[k] & 65535))
    )
      changes[k] |= 1
    if (layers.summary.LOC && (a.locs.has(k) || b.locs.has(k))) {
      const locs = (m: MapData) =>
        (m.locs.get(k) ?? [])
          .map((p) => (m === a ? resolve('loc', p.id) : p.id) * 128 + p.shape * 4 + p.angle)
          .sort((x, y) => Math.floor(x / 128) - Math.floor(y / 128))
      if (locs(a).join() !== locs(b).join()) changes[k] |= 2
    }
    if (layers.summary.NPC && (a.spawns.has(k) || b.spawns.has(k))) {
      const spawns = (m: MapData) =>
        (m.spawns.get(k) ?? []).map((p) =>
          [p.kind, m === a ? resolve(p.kind, p.id) : p.id, p.count].join('/'),
        )
      if (spawns(a).join() !== spawns(b).join()) changes[k] |= 4
    }
  }
  return changes
}
function* referring(c: Catalog, row: Asset) {
  for (const k of c.referrers.get(row.key) ?? []) yield c.items.get(k)!
}

function clips(c: Catalog, item: Asset, original = false) {
  const names = new Set<string>()
  const sequences: Asset[] = []
  function add(row: Asset) {
    if (row.kind !== 'seq' || names.has(row.key) || !row.fields) return
    sequences.push(row)
    names.add(row.key)
  }
  if (item.kind === 'seq') add(item)
  else if (item.frames) {
    for (const row of referring(c, item)) {
      add(row)
      if (sequences.length >= 12) break
    }
  } else
    for (const l of item.links) {
      const seq = c.items.get(l.key)
      if (seq) add(seq)
    }
  const sets = new Map<string, AnimationSet>()
  let remaining = 1024
  const frame = (row: Asset, index: number): Frame | undefined => {
    if (original && row.conversion) row = row.conversion.original
    if (!row.bytes || remaining <= 0) return
    if (!sets.has(row.key)) sets.set(row.key, readSet(row.bytes))
    const { frames, skeleton } = sets.get(row.key)!
    if (frames[index]) {
      remaining--
      // The set decoded for this preview is private. Retain fractional
      // positions and rotations in the source pane without writing them.
      const motion = row.hd?.motion?.[index]
      if (motion)
        for (let i = 0; i < motion.length; i += 2) {
          const channel = motion[i]
          frames[index].values[Math.floor(channel / 3)][channel % 3] = motion[i + 1]
        }
      return playback(skeleton, frames[index])
    }
  }
  const clips: { name: string; frames: Frame[] }[] = []
  for (const seq of sequences.slice(0, 12)) {
    const frames: Frame[] = []
    for (let i = 1; i <= 255; i++) {
      const ref = seq.fields?.['frame' + i]
      if (!ref) break
      const link = c.link('frame' + i, 'animset', ref)
      const set = c.items.get(link.key)
      const f = set && frame(set, link.index!)
      if (!f) {
        frames.length = 0
        break
      }
      frames.push({ ...f, delay: Number(seq.fields?.['delay' + i]) || f.delay || 1 })
    }
    if (frames.length) clips.push({ name: title(seq), frames })
  }
  if (item.frames && remaining) {
    const frames = item.frames
      .slice(0, Math.min(remaining, 255))
      .map((_, i) => frame(item, i)!)
      .filter(Boolean)
    if (frames.length) clips.push({ name: 'Frame order', frames })
  }
  return clips
}

async function mesh(c: Catalog, item: Asset, subject?: string, selection?: Selection, original = false) {
  let actor = item
  const anim = !!item.frames || item.kind === 'seq'
  if (anim) {
    const sequences = item.frames ? [...referring(c, item)] : [item]
    const candidate = sequences
      .slice(0, 50)
      .flatMap((seq) => [...referring(c, seq)].slice(0, 4))
      .find((a) => a.links.some((l) => l.key.startsWith('model:')))
    const explicit = subject ? (c.items.get(subject) ?? c.symbols.get(subject)) : undefined
    check(!subject || explicit, 'Unknown subject. Enter an asset like npc:0 or model:123.')
    actor = explicit ?? candidate ?? c.items.get('npc:0') ?? item
  }
  if (original && actor.conversion) actor = actor.conversion.original
  const paints = actor.hd?.paint ?? actor.baked
  const variants = new Map<string, string[]>()
  const models: Record<string, Uint8Array> = {}
  const fractions: Record<string, Uint8Array> = {}
  const textures = new Map<number, Asset | undefined>()
  // A private model can switch a texture, then reuse a different slot in
  // the project. Preview the same slot and pixels as the pending write.
  function texture(id: number, project = false) {
    const k = key('texture', id)
    const source = c.items.get(k)
    const binding = project ? undefined : selection?.binding(k)
    const slot = binding?.id ?? id
    const target = project ? k : binding?.current?.key
    const asset = target ? selection?.projectArtwork(target) : source
    textures.set(slot, original ? (asset?.conversion?.original ?? asset) : asset)
    return slot
  }
  let count = 0
  let partial = false
  function add(row: Asset | undefined, group: string) {
    if (!row?.model || row.error || count >= 32) partial = true
    if (!row?.model?.faces || count >= 32) return
    const name = 'part' + count++
    const project = selection?.destination?.items.get(row.key) === row
    const paint = project ? undefined : paints
    const bytes = new Uint8Array(
      paint ? paintModel(row.bytes!, row.model, paint, row.faceMaterials) : row.bytes!,
    )
    if (row.model.offsets.length) {
      const view = new DataView(bytes.buffer)
      for (const offset of row.model.offsets) {
        if (paint?.textures?.get(row.bytes!.readUInt16BE(offset)) === 65535) continue
        view.setUint16(offset, texture(view.getUint16(offset), project))
      }
    }
    models[name] = bytes
    if (row.hd?.geometry?.fractions) fractions[name] = new Uint8Array(row.hd.geometry.fractions)
    const parts = variants.get(group) ?? []
    parts.push(name)
    variants.set(group, parts)
  }
  const part = (k: string) => {
    const source = c.items.get(k)
    if (original) return source?.conversion?.original ?? source
    const choice = selection?.choices.get(k)
    if (selection && choice?.action === 'reuse' && !actor.baked)
      return selection.projectArtwork(choice.target!)
    return source
  }
  if (selection && item.kind === 'seq' && item.unsupportedMotion) {
    for (const { row, shape } of bodyParts(selection, actor))
      add(row, shape === undefined ? 'Model' : 'Shape ' + shape)
  } else if (actor.model) add(anim ? part(actor.key) : actor, 'Model')
  else
    for (const l of actor.links) {
      if (!l.key.startsWith('model:')) continue
      const group =
        l.shape !== undefined
          ? 'Shape ' + l.shape
          : /head/.test(l.field)
            ? 'Head'
            : l.field.startsWith('manwear')
              ? 'Worn · male'
              : l.field.startsWith('womanwear')
                ? 'Worn · female'
                : 'Model'
      add(part(l.key), group)
    }
  if (!count && anim) throw Error('Choose an NPC or model with renderable geometry.')
  if (!count && partial) throw Error('The referenced models are unavailable.')
  if (!count) return
  const fields: Fields = {}
  for (const [name, value] of Object.entries(actor.fields ?? {})) {
    if (paints && name.startsWith('recol')) continue
    if (/^(recol|resize|mirror$|angle$)/.test(name)) fields[name] = value
    if (name.startsWith('retex')) {
      const row = c.resolve('texture', value)
      if (row) fields[name] = 'texture' + texture(+row.id)
      else partial = true
    }
  }
  const data: NonNullable<AssetView['mesh']> = {
    // Cache colour pairs are normalized to the 289 renderer's convention.
    revision: c.content ? Number(c.profile) : 289,
    actor: {
      kind: actor.kind,
      symbol: 'part0',
      id: +actor.id,
      file: actor.file ?? '',
      line: actor.line ?? 0,
      name: label(actor),
      fields,
    },
    variants: [...variants].map(([name, parts]) => ({ name, parts })),
    models,
    fractions,
    textures: [],
    clips: clips(c, item, original),
    partial,
  }
  if (selection?.destination && !anim)
    for (const link of actor.links) {
      const choice = selection.choices.get(link.key)
      if (!choice?.subject) continue
      const target = selection.comparison.current(choice.target)!
      if (data.clips.length < 12) data.clips.push(...clips(selection.destination, target))
    }
  for (const [id, asset] of [...textures].slice(0, 24)) {
    if (asset?.graphic && !asset.error) {
      const bytes = await toPng(asset.graphic())
      data.textures.push({ id, symbol: 'texture' + id, bytes: new Uint8Array(bytes) })
    }
  }
  if (data.textures.length !== textures.size) data.partial = true
  return data
}

export async function assetView(
  c: Catalog,
  item: Asset,
  subject?: string,
  selection?: Selection,
  original = false,
): Promise<AssetView> {
  const { id, kind, symbol, file, fields, digest, model } = item
  const view: AssetView = {
    id,
    kind,
    symbol,
    file,
    fields,
    digest,
    title: title(item),
    size: item.size ?? item.bytes?.length,
    stats: item.stats,
    warning: item.error ?? item.warning,
  }
  try {
    if (model && !model.faces) view.warning = 'Blank model · No geometry to display'
    if (model)
      view.stats = {
        Vertices: String(model.vertices),
        Faces: String(model.faces),
        Textures: model.materials.join(', ') || 'None',
      }
    if (item.map) {
      view.map = mapImage(c, item.map)
      view.stats = Object.fromEntries(
        Object.entries(item.map.summary).map(([k, v]) => [k, v.split(' · ')[0]]),
      )
    } else if (item.components) view.components = item.components
    else if (item.graphic) {
      const { width, height, count, data } = item.graphic()
      view.graphic = { width, height, count, data: new Uint8Array(data) }
    } else if (kind === 'texture' && item.average !== undefined) {
      view.materialColour = rgbOf(item.average)
    } else if ((kind === 'song' || kind === 'jingle' || kind === 'synth') && item.bytes) {
      const bytes = new Uint8Array(item.bytes)
      const info = kind === 'synth' ? readSynth(bytes) : readMidi(bytes)
      view.audio = {
        name: view.title,
        kind: kind === 'synth' ? 'synth' : 'midi',
        bytes,
        duration: info.duration,
        tracks: 'tracks' in info ? info.tracks : undefined,
      }
    } else if (kind === 'flo' && fields?.texture) {
      const graphic = c.resolve('texture', fields.texture)?.graphic?.()
      if (graphic) view.graphic = { ...graphic, data: new Uint8Array(graphic.data) }
    } else {
      view.mesh = await mesh(c, item, subject, selection, original)
      if (view.mesh?.partial)
        view.warning ??= 'Partial preview. Some models or materials cannot be displayed.'
    }
  } catch (e) {
    view.warning = 'Preview unavailable · ' + problem(e)
  }
  return view
}

export async function detail(
  s: Selection,
  k: string,
  selected?: string,
  subject?: string,
): Promise<AssetDetail> {
  const item = s.comparison.get(k),
    row = s.describe(k)
  const list = (keys: Iterable<string>, privateCopies = false) => {
    const results: LinkRow[] = []
    for (const key of new Set(keys)) {
      const entry = s.source.items.get(key)
      if (!entry) results.push({ key, title: 'Missing ' + key, status: 'unreadable' })
      else {
        const row = s.describe(key)
        results.push({
          key,
          title: label(entry),
          status: row.status,
          conversion: row.conversion,
          choice: row.choice?.action,
          issue: row.issue,
          privateCopy: privateCopies && entry.kind === 'model' ? true : undefined,
        })
      }
    }
    return results
  }
  const motion = s.destination && item.unsupportedMotion && item.kind === 'seq'
  const actor = motion ? subjectFor(s.source, item, subject ?? row.choice?.subject) : undefined
  const incoming = await assetView(s.source, item, actor?.key ?? subject, s)
  const result: AssetDetail = {
    row,
    aliases: item.aliases,
    incoming,
    dependencies: list(
      item.links.map((l) => l.key),
      !!item.baked,
    ),
    references: list(s.source.referrers.get(k) ?? []),
    candidates: [],
    canCopy: false,
    canUpdate: false,
    changes: [],
  }
  if (!s.destination) return result
  result.features = s.converter.features(item)?.reasons
  result.needsSequence = item.kind === 'animset' && item.unsupportedMotion
  result.conversionIssue = s.converter.failures.get(k)
  result.conversion = item.conversion?.report
  if (
    item.conversion ||
    item.links.some((l) => /^(model|animset|texture):/.test(l.key) && s.source.items.get(l.key)?.conversion)
  )
    result.original = await assetView(s.source, item.conversion?.original ?? item, subject, undefined, true)
  const current = selected ? s.comparison.current(selected) : s.target(k)
  if (selected) check(current && current.kind === item.kind, 'Invalid match')
  result.candidates = s.comparison.candidates(item)
  if (motion) {
    result.motion = { candidates: [], subject: actor?.key }
    try {
      check(actor, 'Choose the character or model to preview replacement motion.')
      const candidates = s.motion.candidates(s, item, actor)
      result.motion.candidates = candidates
      if (current) {
        const signature = s.motion.validate(s, current, actor)
        check(incoming.mesh, 'No renderable subject for the replacement.')
        const frames = clips(s.destination, current)
        check(frames.length, 'No playable frames in the project sequence.')
        result.motion.preview = {
          ...incoming,
          title: label(current),
          warning: undefined,
          mesh: { ...incoming.mesh, clips: frames },
        }
        s.motion.preview(item, signature)
      } else if (!candidates.length) result.motion.issue = 'No project animation fits this subject’s labels.'
    } catch (e) {
      result.motion.issue = problem(e)
    }
  }
  result.copyIssue =
    copyIssue(s.destination, item) ??
    (item.map && s.destination.items.has(k) ? 'This map square already exists.' : undefined)
  result.canCopy = !result.copyIssue
  const assigned = s.assigned.get(item.key)
  if (assigned) result.proposed = assigned.symbol + (assigned.id >= 0 ? ' · ID ' + assigned.id : '')
  if (item.map && !current && result.canCopy) {
    const selected = row.choice?.fields ?? ['MAP', 'LOC']
    result.changes = Object.entries(item.map.summary).map(([field, after]) => ({
      field,
      after,
      enabled: selected.includes(field),
      locked: field === 'MAP' || field === 'LOC' ? 'Required for a new square' : undefined,
    }))
  }
  if (current) {
    if (!result.candidates.some((c) => c.key === current.key))
      result.candidates.unshift({ key: current.key, label: label(current) })
    result.target = current.key
    result.current = await assetView(s.destination, current)
    if (item.map && incoming.map && result.current.map) {
      result.current.map.differences = incoming.map.differences = differences(
        s,
        current,
        item.map,
        incoming.map,
        result.current.map,
      )
    }
    result.updateIssue = updateIssue(s.destination, item, current)
    if (!result.updateIssue) {
      const fields =
        row.choice?.target === current.key || row.choice?.action === 'skip' ? row.choice.fields : undefined
      result.changes = s
        .changes(item, current)
        .map((c) => ({ ...c, enabled: !c.locked && (fields ? fields.includes(c.field) : c.enabled) }))
      if ((item.fields || item.map) && !result.changes.length) result.updateIssue = 'No changed fields'
      else if (result.changes.length && result.changes.every((c) => c.locked))
        result.updateIssue = 'No compatible changes'
      else if (row.status === 'same' && current.key === row.target && !result.changes.length)
        result.updateIssue = 'Already matches'
      result.canUpdate = !result.updateIssue
    }
  }
  return result
}
