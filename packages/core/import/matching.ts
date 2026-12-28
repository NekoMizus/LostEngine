import { check } from '../../cache/checks.ts'
import { weightInGrams } from '../../formats/item.ts'
import { hsl15 } from '../../formats/colour.ts'
import type { Fields } from '../../formats/import/config.ts'
import { remapModel } from '../../formats/import/model.ts'
import { mappedLayers } from './maps.ts'
import { revisionIssue } from './fields.ts'
import { fingerprint } from '../backups.ts'
import {
  Catalog,
  Progress,
  key,
  label,
  linkedFields,
  packFor,
  sceneryPrefix,
  translate,
  type Asset,
  type Resolve,
} from './catalog.ts'
import { categories, type AssetKind, type Confidence, type Status } from './api.ts'

export type Match = {
  status: Status
  manual?: boolean
  reason: string
  target?: string
  confidence: Confidence
}
type Index = Map<string, Asset[]>
const visualReferences = new Set<AssetKind>(['model', 'animset', 'seq', 'sprite'])
function index(map: Index, k: string, value: Asset) {
  const list = map.get(k)
  if (list) list.push(value)
  else map.set(k, [value])
}

export const protectedField = /^(weight|wearpos[23]?|tradeable)$/
function pairedColour(k: string) {
  return k.slice(0, -1) + (k.endsWith('s') ? 'd' : 's')
}
function directColour(asset: Asset, k: string) {
  return (
    ['obj', 'npc'].includes(asset.kind) &&
    Number(asset.fields?.[k]) < 100 &&
    Number(asset.fields?.[pairedColour(k)]) < 100
  )
}
function normalized(asset: Asset, k: string, value?: string) {
  if (value === undefined) return
  if (/^(2d[xy]of|offset[xyz])$/.test(k)) return String((Number(value) << 16) >> 16)
  if (!/^(name|desc|i?op\d)$/.test(k)) {
    if (value === 'true') value = 'yes'
    if (value === 'false') value = 'no'
  }
  if (/^recol\d[sd]$/.test(k)) return directColour(asset, k) ? value : String(hsl15(Number(value)))
  if (k === 'colour') return String(Number(value))
  if (k === 'models')
    return value
      .split(', ')
      .sort((a, b) => parseInt(a) - parseInt(b))
      .join(', ')
  if (k === 'name' && value === asset.symbol && !asset.fields?.name) return
  if (k === 'vislevel' && value === '1') return
  if (['width', 'length', 'size'].includes(k) && value === '1' && asset.kind !== 'inv') return
  if (k.startsWith('resize') && value === '128') return
  if (
    [
      'mirror',
      'occlude',
      'sharelight',
      'hillskew',
      'alwaysontop',
      'stackable',
      'members',
      'reachforward',
      'forcedecor',
      'overlay',
    ].includes(k) &&
    value === 'no' &&
    asset.kind !== 'flo'
  )
    return
  if (['shadow', 'blockrange', 'blockwalk', 'minimap'].includes(k) && value === 'yes') return
  if (/^delay\d+$/.test(k) && value === '0') return
  return value
}
function cacheOmission(c: Catalog, field: string) {
  return !c.content && (protectedField.test(field) || (field === 'desc' && c.profile !== 'legacy'))
}
export function different(c: Catalog, item: Asset, current: Asset, before: Fields, after: Fields) {
  const changes = []
  for (const field of new Set([...Object.keys(after), ...Object.keys(before)])) {
    const a = before[field],
      b = after[field]
    if (item.map && b === undefined) continue
    if (b === undefined && cacheOmission(c, field)) continue
    if (!c.content && field === 'name' && !a) {
      if (b === current.symbol) continue
      if (
        item.kind === 'obj' &&
        current.fields?.model &&
        current.symbol &&
        b === current.symbol[0].toUpperCase() + current.symbol.slice(1).replaceAll('_', ' ')
      )
        continue
    }
    // The legacy client stores both kinds of substitution in one array.
    // A dark colour can encode to the same word as a texture ID.
    if (c.profile === 'legacy' && item.kind === 'loc' && /^re(col|tex)\d[sd]$/.test(field)) {
      const suffix = field.slice(5),
        color = before['recol' + suffix],
        texture = item.fields?.['retex' + suffix]
      if (color !== undefined && texture !== undefined && hsl15(+color) === +texture) continue
    }
    if (a === b) continue
    if (field === 'weight' && a && b) {
      // Cache weights are signed, whole grams. Retain fractional differences
      // when both sides are editable Content.
      const x = weightInGrams(a),
        y = weightInGrams(b)
      if (x !== undefined && y !== undefined && (c.content ? x === y : Math.trunc(x) === Math.trunc(y)))
        continue
    }
    if (normalized(item, field, b) === normalized(current, field, a)) {
      // Crossing the direct-colour threshold can change the meaning of the
      // unedited half of a pair. Offer the actual edit that switches modes.
      if (!/^recol\d[sd]$/.test(field) || directColour(item, field) === directColour(current, field)) continue
      const other = pairedColour(field)
      if (normalized(item, other, after[other]) === normalized(current, other, before[other])) continue
    }
    changes.push({
      field,
      before: a,
      after: b,
      enabled: !protectedField.test(field) && field !== 'NPC' && field !== 'OBJ',
    })
  }
  return changes
}

export function assetFields(c: Catalog, item: Asset, resolve: Resolve): Fields {
  return item.map?.summary ?? translate(c, item, resolve)
}
function assignment(row: Asset, index?: number) {
  if (index !== undefined) return String(row.frames?.[index] ?? -1)
  return row.id
}
function signature(c: Catalog, item: Asset, resolve: Resolve) {
  if (item.components) {
    const widgets = item.components.map(({ name, fields }) => [
      name,
      Object.entries(linkedFields(c, 'interface', fields, resolve)).sort(),
    ])
    return fingerprint(JSON.stringify(widgets))
  }
  const data = translate(c, item, resolve)
  const values = Object.keys(data)
    .sort()
    .flatMap((k) => {
      if (protectedField.test(k)) return []
      const value = normalized(item, k, data[k])
      return value === undefined ? [] : [[k, value]]
    })
  return fingerprint(JSON.stringify(values))
}

function automatic(name: string) {
  return /^(model|anim|base|obj|loc|npc|seq|spotanim|synth|sound|midi|inv|varp|varbit|flo|sprite)_?\d+$/i.test(
    name,
  )
}
export function available(c: Catalog, target: Asset) {
  return (
    !target.unreadable &&
    !!target.symbol &&
    (target.kind === 'sprite' ||
      target.kind === 'map' ||
      target.kind === 'title' ||
      target.kind === 'font' ||
      (target.kind === 'animset' && c.profile === '225'
        ? !!target.frames
        : c.packs.get(packFor(target.kind))?.get(target.symbol) === +target.id))
  )
}
export function copyIssue(c: Catalog, row: Asset) {
  if (row.error) return row.error
  if (row.kind === 'title' || row.kind === 'font')
    return 'The client uses fixed graphic slots. Match to the corresponding graphic.'
  if (row.kind === 'other') return 'No editable source format'
  const blocked = Object.keys(row.fields ?? {}).find((field) => revisionIssue(+c.profile, row.kind, field))
  if (blocked) return 'Revision ' + c.profile + ' does not support ' + blocked
  if (row.map && (!row.map.summary.MAP || !row.map.summary.LOC))
    return 'A new map needs both terrain and scenery'
  if (row.kind === 'sprite' || (row.kind === 'map' && c.profile === '225')) return
  const pack = row.kind === 'animset' && c.profile === '225' ? 'base' : packFor(row.kind)
  if (!c.packs.has(pack)) return 'No ' + pack + '.pack in this project'
}
export function updateIssue(c: Catalog, row: Asset, target: Asset) {
  if (row.error) return row.error
  if (row.kind !== target.kind || !available(c, target) || target.error)
    return 'The destination cannot be replaced safely'
  if (row.map && row.id !== target.id) return 'Different map square'
  if (row.kind === 'font' || row.kind === 'title' || (row.kind === 'sprite' && target.id === 'back')) {
    if (row.id !== target.id) return 'Choose the same graphic slot.'
    if (
      !row.image ||
      row.image.count !== target.image?.count ||
      row.image.width !== target.image.width ||
      row.image.height !== target.image.height
    )
      return 'The dimensions or frame count differ from the destination layout.'
  }
  if (row.frames && row.frames.length !== target.frames?.length)
    return 'Frame count differs. Import a separate animation set.'
  if (
    row.components &&
    (row.components.length !== target.components?.length ||
      row.components.some(({ name }, i) => name !== target.components![i].name))
  )
    return 'Component IDs differ. Import a separate interface.'
  if (row.image && target.image && row.image.count < target.image.count)
    return 'The replacement has fewer frames than the existing sheet.'
}

export class Comparison {
  source: Catalog
  target?: Catalog
  matches = new Map<string, Match>()
  private digests: Index = new Map()
  private geometry: Index = new Map()
  private titles: Index = new Map()
  private byKind: Index = new Map()
  private shapeCopies = new Map<string, Asset>()
  // Equivalence is for comparing dependencies only. It never assigns a
  // destination to an ambiguous asset or permits a write to one.
  private equivalent = new Map<string, Asset>()
  private unresolved: Index = new Map()
  private order: AssetKind[] = []
  constructor(source: Catalog, target?: Catalog) {
    this.source = source
    this.target = target
  }
  get(k: string) {
    const asset = this.source.items.get(k)
    check(asset, 'Unknown library entry.')
    return asset
  }
  current(k?: string) {
    return k ? this.target?.items.get(k) : undefined
  }
  // Compare referenced IDs only after resolving them in the destination.
  // Matching raw numbers across clients would hide swapped models and frames.
  private original: Resolve = (l) => {
    const row = this.reference(l.key, l.field)
    return row ? assignment(row, l.index) : '?' + l.key
  }
  private mapped: Resolve = (l) => {
    const k = this.matches.get(l.key)?.target
    const row = k ? this.reference(k, l.field) : this.unresolved.get(l.key)?.[0]
    return row ? assignment(row, l.index) : '?' + l.key
  }
  private digest(item: Asset, source: boolean) {
    const c = source ? this.source : this.target!
    if (item.map || item.error || item.kind === 'inv') return
    if (item.fields || item.components) return signature(c, item, source ? this.mapped : this.original)
    if (item.model?.materials.length && source) {
      const ids = new Map<number, number>()
      for (const n of item.model.materials) {
        const assigned = +this.mapped({ key: key('texture', n), field: 'texture' })
        if (!Number.isInteger(assigned)) return
        ids.set(n, assigned)
      }
      return fingerprint(remapModel(item.bytes!, item.model.offsets, (n) => ids.get(n)!))
    }
    return item.digest
  }
  // A single model can also be written under a separate stem so that the
  // compiler picks up exactly the intended scenery shapes. Only collapse
  // these copies when there is one byte-identical original.
  private indexCopies() {
    const prefix = sceneryPrefix(this.source)
    const originals = new Map<string, Asset | null>()
    const copies: Asset[] = []
    for (const row of this.byKind.get('model') ?? []) {
      if (!row.digest || row.error) continue
      const name = row.symbol!
      if (
        name.startsWith(prefix) &&
        /^\d+(m\d+)?(_[a-z0-9])?$/.test(name.slice(prefix.length)) &&
        [...(this.target!.referrers.get(row.key) ?? [])].some((k) => k.startsWith('loc:'))
      )
        copies.push(row)
      else originals.set(row.digest, originals.has(row.digest) ? null : row)
    }
    for (const row of copies) {
      const original = originals.get(row.digest!)
      if (original) this.shapeCopies.set(row.key, original)
    }
  }
  private reference(k: string, field: string) {
    return (
      this.equivalent.get(k) ??
      (this.source.content && field === 'models' ? this.shapeCopies.get(k) : undefined) ??
      this.current(k)
    )
  }
  equivalentFields(item: Asset, current: Asset) {
    const before = translate(this.target!, current, this.original)
    const after = translate(this.source, item, this.mapped)
    return new Set(
      item.links
        .map(({ field }) => field)
        .filter(
          (field) => normalized(current, field, before[field]) === normalized(item, field, after[field]),
        ),
    )
  }
  // A square can identify the one equivalent scenery type it already uses.
  // This hint is limited to display and comparison. Writing a changed layer
  // still requires an approved binding for every ambiguous placement.
  mapResolver(current: Asset, selected?: (k: string) => number | undefined) {
    const hints = new Map<string, number | undefined>()
    let used: Set<string> | undefined
    return (k: string) => {
      const choice = selected?.(k)
      if (choice !== undefined) return choice
      const match = this.matches.get(k)
      if (match?.target) return Number(this.current(match.target)?.id)
      if (match?.status === 'new') return -1
      const exact = this.unresolved.get(k)
      if (!exact || !k.startsWith('loc:')) return
      if (!hints.has(k)) {
        used ??= new Set(current.links.map((l) => l.key))
        const found = exact.filter((row) => used!.has(row.key))
        hints.set(k, found.length === 1 ? Number(found[0].id) : undefined)
      }
      return hints.get(k)
    }
  }
  async compare(progress: Progress) {
    const dest = this.target
    if (dest) {
      for (const item of dest.items.values()) {
        if (!available(dest, item)) continue
        index(this.byKind, item.kind, item)
        if (item.title) index(this.titles, key(item.kind, item.title.toLowerCase()), item)
        if (item.model) index(this.geometry, item.model.geometry, item)
      }
      this.indexCopies()
    }
    const batches: Index = new Map()
    for (const item of this.source.items.values()) index(batches, item.kind, item)
    this.order = [
      'texture',
      'sprite',
      'title',
      'font',
      'synth',
      'song',
      'jingle',
      'model',
      'animset',
      'varp',
      'inv',
      'flo',
      'varbit',
      'obj',
      'seq',
      'loc',
      'npc',
      'spotanim',
      'idk',
      'interface',
      'map',
      'other',
    ]
    let done = 0
    for (const kind of this.order) {
      // Index in dependency order so definitions and widgets use the same
      // identities as their already indexed visual assets.
      for (const item of this.byKind.get(kind) ?? []) {
        const digest = this.digest(item, false)
        if (!digest) continue
        const k = key(kind, digest)
        index(this.digests, k, item)
        if (!this.source.content && visualReferences.has(kind)) {
          const first = this.digests.get(k)![0]
          if (first !== item) this.equivalent.set(item.key, first)
        }
      }
      for (const item of batches.get(kind) ?? []) {
        if (!(done++ % 256))
          await progress.tick(
            dest ? 'Comparing ' + categories[kind] : 'Cataloguing assets',
            done,
            this.source.items.size,
          )
        this.matches.set(item.key, this.match(item))
      }
    }
    // Equipment and animation overrides can refer to each other.
    if (dest)
      for (const item of batches.get('obj') ?? [])
        if (item.links.some((l) => l.key.startsWith('seq:') || l.key.startsWith('obj:')))
          this.matches.set(item.key, this.match(item))
  }
  // Recheck only the affected dependency graph. Rebuilding all destination
  // fingerprints per preview is prohibitive on a full JS5 cache.
  reconsider(changed: Iterable<string>) {
    const affected = new Set(changed)
    const batches: Index = new Map()
    for (const k of affected) {
      const item = this.get(k)
      index(batches, item.kind, item)
      for (const parent of this.source.referrers.get(k) ?? []) affected.add(parent)
    }
    for (const kind of this.order)
      for (const item of batches.get(kind) ?? []) {
        this.unresolved.delete(item.key)
        this.matches.set(item.key, this.match(item))
      }
    for (const item of batches.get('obj') ?? []) {
      this.unresolved.delete(item.key)
      this.matches.set(item.key, this.match(item))
    }
  }
  private suggestions(item: Asset) {
    const dest = this.target!
    const id = dest.items.get(item.key)
    const symbol = item.symbol && !automatic(item.symbol) ? dest.resolve(item.kind, item.symbol) : undefined
    const names = item.title ? (this.titles.get(key(item.kind, item.title.toLowerCase())) ?? []) : []
    const aliases = item.aliases.flatMap((a) => {
      if (a.source === 'Definition' || a.source === 'Content symbol' || a.source.startsWith('Used by '))
        return []
      const row = dest.resolve(item.kind, a.name)
      return row ? [row] : []
    })
    const geometry = item.model ? (this.geometry.get(item.model.geometry) ?? []) : []
    const digest = this.digest(item, true)
    const exact = digest ? (this.digests.get(key(item.kind, digest)) ?? []) : []
    return { id, symbol, names, aliases, geometry, exact }
  }
  private match(item: Asset): Match {
    const dest = this.target
    const confidence = item.aliases[0]?.confidence ?? 'Unknown'
    const blocked = (reason: string): Match => ({
      status: item.unreadable ? 'unreadable' : 'incompatible',
      reason,
      confidence,
    })
    if (item.error) {
      // Server-only variables are valid dependencies when Content symbols agree.
      if (dest && item.kind === 'varp' && item.symbol && this.source.content) {
        const bound = dest.resolve('varp', item.symbol)
        if (bound && available(dest, bound))
          return {
            status: 'same',
            reason: 'Existing server variable',
            target: bound.key,
            confidence: 'Confirmed',
          }
      }
      return blocked(item.error)
    }
    if (!dest) return { status: 'view', reason: item.warning ?? 'Read-only source', confidence }
    const { id, symbol, names, aliases, geometry, exact } = this.suggestions(item)
    const issue = copyIssue(dest, item)
    const uncertain = (reason: string): Match => ({ status: 'ambiguous', reason, confidence: 'Suggested' })
    // The unpainted model's fingerprint cannot establish equality for a
    // definition whose final artwork will live in new, private model slots.
    if (item.baked) {
      if (id || names.length || aliases.length || exact.length)
        return uncertain('Choose a destination for the new colour variant')
      if (issue) return blocked(issue)
      return { status: 'new', reason: 'New colour variant with private models', confidence }
    }
    const match = (target: Asset, reason: string, same = false): Match => {
      if (!available(dest, target) || target.error) return uncertain('The destination needs review')
      let changes: ReturnType<typeof different> | undefined
      if (!same && item.map) {
        const incoming = mappedLayers(item.map, this.mapResolver(target))
        changes = different(this.source, item, target, target.map!.summary, incoming)
        same = !changes.length
      }
      if (
        item.fields &&
        target.fields &&
        (!same ||
          [...Object.keys(item.fields), ...Object.keys(target.fields)].some(
            (k) => protectedField.test(k) && item.fields![k] !== target.fields![k],
          ))
      ) {
        const before = translate(dest, target, this.original),
          after = translate(this.source, item, this.mapped)
        const identical =
          this.source.content &&
          item.symbol === target.symbol &&
          item.digest === target.digest &&
          (!item.parts || JSON.stringify(item.parts) === JSON.stringify(target.parts))
        changes = identical ? [] : different(this.source, item, target, before, after)
        same = !changes.length
      }
      if (!same && updateIssue(dest, item, target)) return uncertain(updateIssue(dest, item, target)!)
      if (!same && changes) {
        const possible = changes.filter((c) => !revisionIssue(+dest.profile, item.kind, c.field))
        if (!possible.length)
          return { ...blocked('No compatible fields for revision ' + dest.profile), target: target.key }
        if (possible.every((c) => !c.enabled))
          return {
            target: target.key,
            status: 'updated',
            reason: 'Choose fields or layers individually',
            confidence: 'High',
            manual: true,
          }
      }
      return {
        target: target.key,
        status: same ? 'same' : 'updated',
        reason: same ? 'Equivalent ' + reason : reason,
        confidence: same ? 'Exact' : 'High',
      }
    }
    if (item.map && id) return match(id, 'square coordinates')
    if ((item.kind === 'font' || item.kind === 'title') && id)
      return match(id, 'fixed graphic slot', id.digest === item.digest)
    if (issue && !item.fields) return blocked(issue)
    if (exact.length) {
      const named = symbol && exact.includes(symbol) ? symbol : undefined
      const originals = item.model ? exact.filter((row) => !this.shapeCopies.has(row.key)) : exact
      const found =
        named ?? (id && exact.includes(id) ? id : originals.length === 1 ? originals[0] : undefined)
      if (found && (!symbol || symbol === found)) return match(found, 'content and references', true)
      if (!this.source.content && !symbol && (visualReferences.has(item.kind) || item.kind === 'loc'))
        this.unresolved.set(item.key, exact)
      if (!symbol) return uncertain('Several equivalent assets')
    }
    if (item.model) {
      const candidate = symbol ?? id
      if (!item.conversion && candidate && geometry.includes(candidate))
        return match(candidate, 'Same geometry and identity')
      if (geometry.length || candidate || aliases.length)
        return uncertain(geometry.length ? 'Similar geometry' : 'Model identity or geometry differs')
    }
    if (symbol) return match(symbol, 'Shared Content symbol')
    if (id?.fields && item.fields && !id.error && item.kind !== 'inv' && item.kind !== 'varp') {
      const before = translate(dest, id, this.original),
        after = translate(this.source, item, this.mapped)
      if (!different(this.source, item, id, before, after).length)
        return match(id, 'client fields and ID', true)
    }
    if (id && item.title && id.title?.toLowerCase() === item.title.toLowerCase())
      return match(id, 'Shared name and ID')
    if (item.kind === 'varp' && item.fields?.clientcode) {
      const same = (this.byKind.get('varp') ?? []).filter(
        (r) => r.fields?.clientcode === item.fields!.clientcode,
      )
      if (same.length === 1) return match(same[0], 'Client code', true)
    }
    if (issue) return blocked(issue)
    if (item.kind === 'varp' || item.kind === 'inv') return uncertain('Confirm the destination binding')
    if (
      id &&
      item.frames &&
      this.source.content &&
      id.symbol === item.symbol &&
      id.frames?.every((v, i) => v === item.frames![i])
    )
      return match(id, 'Shared frame IDs')
    if (id || names.length || aliases.length)
      return uncertain(id ? 'ID overlaps another asset' : 'Possible name match')
    return { status: 'new', reason: 'No destination match', confidence }
  }
  candidates(item: Asset, query = '') {
    if (!this.target) return []
    const s = this.suggestions(item)
    const q = query.trim().toLowerCase()
    const rows = new Set<Asset>()
    const add = (row?: Asset) => {
      if (!row || rows.size >= 80 || !available(this.target!, row)) return
      if (q.startsWith('#')) {
        if (row.id.toLowerCase() !== q.slice(1)) return
      } else if (
        q &&
        ![row.key, row.symbol, row.title, ...row.aliases.map((a) => a.name)].some((name) =>
          name?.toLowerCase().includes(q),
        )
      )
        return
      rows.add(row)
    }
    add(this.current(this.matches.get(item.key)?.target))
    add(s.symbol)
    add(s.id)
    if (!item.map) {
      for (const list of [s.exact, s.geometry, s.aliases, s.names]) for (const row of list) add(row)
      if (q || item.kind === 'flo' || item.kind === 'texture')
        for (const row of this.byKind.get(item.kind) ?? []) {
          if (rows.size >= 80) break
          add(row)
        }
    }
    return [...rows].map((row) => ({ key: row.key, label: label(row) }))
  }
}
