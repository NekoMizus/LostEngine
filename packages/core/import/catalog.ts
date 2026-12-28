import { setImmediate } from 'node:timers/promises'
import { check, problem } from '../../cache/checks.ts'
import { inspectModel, type ModelFeatures } from '../../formats/import/model.ts'
import { setBytes, splitSet, type PackedFrame } from '../../formats/import/animation.ts'
import type { Component } from '../../formats/import/panel.ts'
import type { Fields, Part, SourcePaint } from '../../formats/import/config.ts'
import { imageInfo, type Graphic } from '../../formats/import/graphic.ts'
import { jpeg } from '../../formats/import/title.ts'
import { trackInfo } from '../../formats/import/track.ts'
import { assetLimit } from '../../formats/legacy.ts'
import { readSynth } from '../../formats/synth.ts'
import { readMidi } from '../../formats/midi.ts'
import { suffixes } from '../../formats/definitions.ts'
import { fieldsFor, fieldProblem } from './fields.ts'
import { fingerprint } from '../backups.ts'
import { type Alias, type AssetKind, type LibraryProgress, type ConversionReport } from './api.ts'
import type { Dictionary, Identity } from './dictionary.ts'
import type { Layers } from './maps.ts'

export type Asset = Identity & {
  key: string
  file?: string
  groups?: string[]
  line?: number
  size?: number
  bytes?: Buffer
  model?: ReturnType<typeof inspectModel>
  frames?: number[]
  base?: number
  fields?: Fields
  parts?: Part[]
  components?: Component[]
  graphic?: () => Graphic
  image?: ReturnType<typeof imageInfo>
  map?: Layers
  stats?: Fields
  error?: string
  warning?: string
  unreadable?: boolean
  hd?: {
    reasons: string[]
    geometry?: ModelFeatures
    motion?: (Float32Array | undefined)[]
    paint?: SourcePaint
  }
  // A cache face key may have no equivalent in the Content RGB15 syntax.
  // Such a definition uses private copies instead of editing a shared model.
  baked?: SourcePaint & { averages: Map<number, number> }
  faceMaterials?: Uint32Array
  conversion?: { original: Asset; report: ConversionReport }
  average?: number
  unsupportedMotion?: boolean
  aliases: Alias[]
  links: Link[]
}
export type Entry = Omit<Asset, 'key' | 'links' | 'aliases'>
export type Link = { field: string; key: string; index?: number; shape?: number }
export type Resolve = (link: Link) => string
export const key = (kind: AssetKind, id: string | number) => kind + ':' + id
export function title(row: Asset) {
  return row.aliases[0]?.name ?? row.title ?? row.symbol ?? row.kind + ' ' + row.id
}
export function label(row: Asset) {
  return title(row) + ' · ' + row.kind + ' ' + row.id
}

export class Progress {
  last = 0
  private emit: (update: LibraryProgress) => void
  signal: AbortSignal
  constructor(signal = new AbortController().signal, emit: (update: LibraryProgress) => void = () => {}) {
    this.emit = emit
    this.signal = signal
  }
  async tick(stage: string, count = 0, total?: number, force = false) {
    this.signal.throwIfAborted()
    const now = Date.now()
    if (!force && now - this.last < 60) return
    this.last = now
    this.emit({ stage, count, total })
    await setImmediate(undefined, { signal: this.signal })
  }
}

export function packFor(kind: AssetKind) {
  return kind === 'song' || kind === 'jingle' ? 'midi' : kind
}

export function sceneryPrefix(c: Catalog) {
  return 'imp_' + c.profile.toLowerCase().replace(/[^a-z0-9_]/g, '_') + '_loc_'
}

export class Catalog {
  readonly items = new Map<string, Asset>()
  readonly symbols = new Map<string, Asset>()
  readonly frames = new Map<number, { key: string; index: number }>()
  readonly packs = new Map<string, Map<string, number>>()
  readonly paths = new Map<string, string>()
  readonly referrers = new Map<string, Set<string>>()
  readonly profile: string
  readonly content: boolean
  private total = 0
  constructor(profile: string, content = false) {
    this.profile = profile
    this.content = content
  }
  resolve(kind: AssetKind, value: string) {
    return this.content ? this.symbols.get(key(kind, value)) : this.items.get(key(kind, value))
  }
  ref(kind: AssetKind, value: string) {
    return this.resolve(kind, value)?.key ?? key(kind, this.content ? '?' + value : value)
  }
  link(field: string, kind: AssetKind, value: string): Link {
    if (kind === 'animset') {
      const id = this.content ? this.packs.get('anim')?.get(value) : Number(value)
      const result = this.frames.get(id ?? -1)
      if (result) return { field, ...result }
      return { field, key: 'frame:' + value }
    }
    return { field, key: this.ref(kind, value) }
  }
  add(entry: Entry) {
    check(this.items.size < 600000, 'Too many assets in this source.')
    const geo = entry.hd?.geometry
    const size =
      (entry.bytes?.length ?? entry.map?.size ?? 0) +
      (geo?.weights?.length ?? 0) +
      (geo?.materials?.length ?? 0) +
      (geo?.tints?.length ?? 0) +
      (geo?.shading?.length ?? 0) +
      (geo?.fractions?.length ?? 0) +
      (entry.faceMaterials?.byteLength ?? 0) +
      (entry.hd?.motion?.reduce((sum, f) => sum + (f?.byteLength ?? 0), 0) ?? 0)
    check(this.total + size <= 768 * 1024 ** 2, 'Decoded assets exceed the library size limit.')
    const k = key(entry.kind, entry.id)
    if (this.items.has(k)) {
      this.items.get(k)!.hd = undefined
      this.items.get(k)!.error = 'Duplicate ' + k
      return
    }
    const item: Asset = { ...entry, key: k, links: [], aliases: [] }
    this.items.set(k, item)
    if (item.symbol) {
      const ref = key(item.kind, item.symbol)
      const other = this.symbols.get(ref)
      if (other) item.error = other.error = 'Duplicate symbol ' + item.symbol
      this.symbols.set(ref, item)
    }
    if (item.frames)
      for (const [index, id] of item.frames.entries()) {
        const other = this.frames.get(id)
        if (other) {
          item.hd = this.items.get(other.key)!.hd = undefined
          item.error = this.items.get(other.key)!.error = 'Duplicate frame ' + id
        }
        this.frames.set(id, { key: k, index })
      }
    this.total += size
    return item
  }
  // Conversions keep their source key and frame IDs. Only their outgoing
  // references (for example baked materials) can change.
  replace(item: Asset) {
    const previous = this.items.get(item.key)!
    this.items.set(item.key, item)
    if (previous.links === item.links) return
    const retained = new Set(item.links.map((link) => link.key))
    for (const link of previous.links)
      if (!retained.has(link.key)) this.referrers.get(link.key)?.delete(item.key)
    for (const link of item.links) {
      let back = this.referrers.get(link.key)
      if (!back) this.referrers.set(link.key, (back = new Set()))
      back.add(item.key)
    }
  }
  attempt(info: Entry, read: () => Partial<Entry>) {
    let result
    try {
      result = read()
    } catch (e) {
      result = { error: problem(e), unreadable: e instanceof RangeError }
    }
    return this.add({ ...info, ...result })
  }
  // Client models and sequences often lack names. Surface a few directly
  // related labels for discovery, keeping them separate from match evidence.
  name(item: Asset, names: Dictionary) {
    item.aliases = names.aliases(this.profile, item)
    if (item.aliases.length || !['model', 'seq', 'animset', 'sprite'].includes(item.kind)) return
    for (const k of this.referrers.get(item.key) ?? []) {
      const owner = this.items.get(k)!
      const base = owner.title ?? owner.symbol ?? owner.aliases[0]?.name
      if (!base || base === 'null') continue
      const link = owner.links.find((l) => l.key === item.key)!
      const value = base + ' · ' + (link.shape !== undefined ? 'shape ' + link.shape : link.field)
      if (item.aliases.some((a) => a.name === value)) continue
      item.aliases.push({ name: value, source: 'Used by ' + owner.key, confidence: 'Suggested' })
      if (item.aliases.length === 3) break
    }
  }
  // Resolve symbols only after all packs and sources have been indexed.
  async index(names: Dictionary, progress: Progress) {
    this.referrers.clear()
    let count = 0
    for (const item of this.items.values()) {
      if (!(count++ % 256)) await progress.tick('Indexing names and references', count, this.items.size)
      const links: Link[] = []
      const remember = (link: Link) => {
        links.push(link)
        return link.key
      }
      if (item.model)
        for (const id of item.model.materials) remember({ field: 'texture', key: key('texture', id) })
      const materials = item.hd?.geometry?.materials
      if (materials && !item.model?.materials.length) {
        const ids = new Set<number>()
        for (let i = 0; i < materials.length; i += 2) {
          const id = materials.readUInt16BE(i) - 1
          if (id >= 0) ids.add(id)
        }
        for (const id of ids) remember({ field: 'texture', key: key('texture', id) })
      }
      if (item.fields) {
        if (item.kind === 'loc' && this.content) {
          item.parts = []
          for (const [k, value] of Object.entries(item.fields))
            if (isLocModel(k)) {
              const start = item.parts.length
              for (const [shape, suffix] of suffixes.entries())
                if (this.resolve('model', value + suffix)) item.parts.push({ id: value + suffix, shape })
              if (item.parts.length === start) item.parts.push({ id: value, shape: 10 })
            }
        }
        translate(this, item, remember)
      }
      for (const c of item.components ?? []) linkedFields(this, 'interface', c.fields, remember)
      if (item.map) links.push(...item.map.links)
      if (!item.error && item.kind === 'seq' && links.some((l) => this.items.get(l.key)?.unsupportedMotion)) {
        item.unsupportedMotion = true
        item.error = 'The source rig requires a compatible project animation.'
      }
      item.links = links
      for (const link of links) {
        let back = this.referrers.get(link.key)
        if (!back) this.referrers.set(link.key, (back = new Set()))
        back.add(item.key)
      }
    }
    // Name sequences before their frame sets so an NPC can label both.
    count = 0
    for (const sets of [false, true]) {
      for (const item of this.items.values()) {
        if ((item.kind === 'animset') !== sets) continue
        if (!(count++ % 256)) await progress.tick('Looking up asset names', count, this.items.size)
        this.name(item, names)
      }
    }
  }
}

export function model(bytes: Buffer, preview = false) {
  return { model: inspectModel(bytes, preview), digest: fingerprint(bytes), bytes }
}

export function animation(bytes: Buffer, frames?: number[]) {
  const parsed = splitSet(bytes)
  check(parsed.length > 0, 'Empty animation')
  const normalized = setBytes(parsed.map((f, id) => ({ ...f, id })))
  return {
    bytes,
    frames: frames ?? parsed.map((f) => f.id),
    digest: fingerprint(normalized),
    stats: { Frames: String(parsed.length), Transforms: String(parsed[0].base[0]) },
  }
}
// A set has separate 16-bit byte lengths for its masks and values. Split
// large skeletons on frame boundaries, preserving the external frame lookup.
export function chunks(frames: PackedFrame[]) {
  const groups: PackedFrame[][] = []
  let masks = 0,
    values = 0
  for (const f of frames) {
    const last = groups.at(-1)
    if (
      !last ||
      last.length >= 21845 ||
      masks + f.mask.length > 65535 ||
      values + f.values.length > 65535 ||
      !last[0].base.equals(f.base)
    ) {
      groups.push([])
      masks = 0
      values = 0
    }
    groups.at(-1)!.push(f)
    masks += f.mask.length
    values += f.values.length
  }
  return groups
}
export function frameGroup(ordered: PackedFrame[]) {
  const frames = ordered.map((f) => f.id)
  return animation(setBytes(ordered.map((f, id) => ({ ...f, id }))), frames)
}

export function graphic(kind: AssetKind, get: () => Graphic) {
  const info = imageInfo(get())
  let error = info.reason || undefined
  if (
    kind === 'texture' &&
    (info.count !== 1 || info.width !== info.height || ![64, 128].includes(info.width))
  )
    error = 'Textures must be 64 or 128 pixels square'
  return {
    graphic: get,
    image: info,
    error,
    digest: info.digest,
    stats: {
      Size: info.width + ' × ' + info.height,
      Frames: String(info.count),
      Colours: String(info.colors),
    },
  }
}

export async function background(c: Catalog, bytes: Buffer, file: string) {
  const info: Entry = { kind: 'title', symbol: 'background', id: 'background', file }
  try {
    const image = await jpeg(bytes)
    c.add({
      ...info,
      bytes,
      graphic: () => image,
      digest: fingerprint(bytes),
      image: imageInfo(image),
      stats: { Size: image.width + ' × ' + image.height, Format: 'JPEG' },
    })
  } catch (e) {
    c.add({ ...info, unreadable: true, error: problem(e) })
  }
}
export function sound(kind: AssetKind, bytes: Buffer) {
  check(bytes.length && bytes.length <= assetLimit, 'Unsupported audio size')
  if (kind === 'synth') {
    const { duration, tones } = readSynth(bytes)
    return {
      bytes,
      digest: fingerprint(bytes),
      stats: { Duration: Math.round(duration * 1000) + ' ms', Tones: String(tones.length) } as Fields,
    }
  }
  const { signature, tracks, events } = trackInfo(bytes)
  const { duration } = readMidi(bytes)
  return {
    bytes,
    digest: signature,
    stats: {
      Duration: Math.round(duration * 1000) + ' ms',
      Tracks: String(tracks),
      Events: String(events),
    } as Fields,
  }
}

export function definition(kind: AssetKind, raw: Fields, parts?: Part[]) {
  const fields = fieldsFor(kind, raw)
  const error =
    fieldProblem(kind, fields) ??
    (parts?.some((p) => !Number.isInteger(p.shape) || p.shape > 22) ? 'Unsupported scenery shape' : undefined)
  const digest = fingerprint(JSON.stringify([Object.entries(fields).sort(), parts ?? []]))
  return { fields, parts, error, digest, title: fields.name }
}

export function isLocModel(k: string) {
  return /^model\d*$/.test(k)
}
export function linkedFields(c: Catalog, kind: AssetKind, fields: Fields, resolve: Resolve) {
  const out: Fields = {}
  for (const [field, value] of Object.entries(fields)) {
    if (kind === 'loc' && isLocModel(field)) continue
    let type: AssetKind | undefined
    if (/^(model\d*|activemodel|head\d+|(wo)?man(wear|head)\d*)$/.test(field)) type = 'model'
    else if (/^(anim|activeanim|readyanim|walkanim|code10)$/.test(field)) type = 'seq'
    else if (/^i?frame\d+$/.test(field)) type = 'animset'
    else if (/^count\d+$/.test(field) || (field.startsWith('replaceheld') && value !== 'hide')) type = 'obj'
    else if (field === 'basevar') type = 'varp'
    else if (field === 'texture' || field.startsWith('retex')) type = 'texture'
    else if (field === 'graphic' || field === 'activegraphic') type = 'sprite'
    if (!type) {
      out[field] = value
      continue
    }
    const parts = value.split(',')
    for (let i = 0; i < (field === 'walkanim' ? parts.length : 1); i++)
      parts[i] = resolve(c.link(field, type, parts[i]))
    out[field] = parts.join(',')
  }
  return out
}
export function translate(c: Catalog, item: Asset, resolve: Resolve) {
  const fields = linkedFields(c, item.kind, item.fields ?? {}, resolve)
  if (item.parts?.length) {
    fields.models = item.parts
      .map(({ id, shape }) => shape + '=' + resolve({ key: c.ref('model', id), field: 'models', shape }))
      .join(', ')
  }
  return fields
}
