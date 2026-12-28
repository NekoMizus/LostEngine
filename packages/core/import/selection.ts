import type { Fields } from '../../formats/import/config.ts'
import { frameCount, framePieces } from '../../formats/import/title.ts'
import { check, problem, jagHash } from '../../cache/checks.ts'
import { mappedLayers } from './maps.ts'
import { checkFields, revisionIssue } from './fields.ts'
import { convertSynth } from '../../formats/synth.ts'
import { suffixes } from '../../formats/definitions.ts'
import { maxDefinitionId } from '../../revisions/index.ts'
import { assetFields, Comparison, copyIssue, different, updateIssue, available } from './matching.ts'
import { Converter } from './conversion.ts'
import { NativeMotion, subjectFor } from './motion.ts'
import { label, packFor, sceneryPrefix, title, type Asset, type Catalog, type Resolve } from './catalog.ts'
import {
  categories,
  statuses,
  type ChangeChoice,
  type Choice,
  type Filter,
  type LibraryPage,
  type ResultRow,
  type SelectionSummary,
} from './api.ts'

export type Assigned = {
  symbol: string
  id: number
  frames?: number[]
  current?: Asset
  registration?: Registration
}
export type Decision = {
  asset: Asset
  choice: Choice
  fields?: Set<string>
  painted?: Map<string, string>
  motionUsers?: Asset[]
  required: boolean
}
export type Registration = { pack: string; id: number; symbol: string }
export const chunk = 100

// Every media member starts with a two-byte offset into the shared index.
// The game frame is written as separate pieces with one palette per piece.
function spriteIndexBytes(asset: Asset, name: string) {
  const image = asset.image
  if (!image) return 0
  const copies = name === 'back' ? frameCount(image.width) : 1
  return copies * (5 + 3 * (image.colors - 1) + 7 * image.count)
}
function maxId(pack: string, revision: number) {
  // The fixed floor palette also feeds the historical world map compiler.
  if (pack === 'flo') return revision === 225 ? 78 : revision < 254 ? 88 : 102
  if (pack === 'texture') return 49
  if (pack === 'idk') return 255
  if (pack === 'synth') return revision === 291 ? 4999 : 999
  if (['anim', 'animset', 'base', 'midi', 'map', 'model'].includes(pack)) return 65534
  return maxDefinitionId(pack)
}

function validSymbol(name: string) {
  return /^[a-z][a-z0-9_]{0,39}$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d|null)$/.test(name)
}
function suggested(item: Asset, c: Catalog) {
  const alias = item.symbol ?? item.aliases.find((a) => a.confidence !== 'Suggested')?.name
  const owner = [...(c.referrers.get(item.key) ?? [])]
    .slice(0, 4)
    .map((k) => c.items.get(k)!)
    .find((r) => r.title)
  const stem =
    alias ??
    (owner?.title ? owner.title + '_' + item.kind : 'imp_' + c.profile + '_' + item.kind + '_' + item.id)
  const name = stem
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36)
  return validSymbol(name) ? name : ('imp_' + item.kind + '_' + name).slice(0, 36)
}
function original(asset: Asset) {
  return { symbol: asset.symbol!, id: Number(asset.id), frames: asset.frames, current: asset }
}
function numbered(names: Map<string, number>) {
  return new Map([...names].map(([name, id]) => [id, name]))
}

export class Selection {
  readonly converter: Converter
  readonly motion = new NativeMotion()
  readonly comparison: Comparison
  readonly source: Catalog
  readonly destination?: Catalog
  readonly choices = new Map<string, Choice>()
  readonly decisions = new Map<string, Decision>()
  // Destination key to the source which will replace it in this batch.
  readonly updates = new Map<string, string>()
  readonly issues = new Map<string, string>()
  readonly assigned = new Map<string, Assigned>()
  readonly registrations: Registration[] = []
  readonly scenery = new Map<string, string[]>()
  readonly copies: { source: string; symbol: string; paint?: Asset['baked'] }[] = []
  readonly frameNames: Map<number, string>
  private existingFrames: Map<number, string>
  private next = new Map<string, number>()
  private taken = new Map<string, Set<string>>()
  private families = new Set<string>()
  private suffixNumbers = new Map<string, number>()
  private browse: string[]
  constructor(comparison: Comparison) {
    this.comparison = comparison
    this.converter = new Converter(comparison)
    this.source = comparison.source
    this.destination = comparison.target
    this.existingFrames = numbered(this.destination?.packs.get('anim') ?? new Map())
    this.frameNames = new Map(this.existingFrames)
    const order = this.destination
      ? ['updated', 'new', 'ambiguous', 'same', 'incompatible', 'unreadable']
      : ['view', 'incompatible', 'unreadable']
    this.browse = [...this.source.items.values()]
      .sort((a, b) => order.indexOf(this.status(a)) - order.indexOf(this.status(b)))
      .map((row) => row.key)
  }
  private conversion(item: Asset) {
    if (!this.destination) return
    if (item.conversion) return 'converted'
    if (this.converter.features(item)) return 'available'
  }
  private status(item: Asset) {
    return this.comparison.matches.get(item.key)!.status
  }
  private row(item: Asset): ResultRow {
    const match = this.comparison.matches.get(item.key)!
    const decision = this.decisions.get(item.key)
    return {
      key: item.key,
      kind: item.kind,
      id: item.id,
      name: title(item),
      symbol: item.symbol,
      ...match,
      conversion: this.conversion(item),
      choice: decision?.choice ?? this.choices.get(item.key),
      required: decision?.required,
      issue: this.issues.get(item.key),
    }
  }
  describe(k: string) {
    return this.row(this.comparison.get(k))
  }
  *filtered(filter: Filter) {
    check(
      !filter.conversion || ['available', 'converted'].includes(filter.conversion),
      'Invalid conversion filter',
    )
    check(!filter.kind || Object.hasOwn(categories, filter.kind), 'Unknown asset category')
    check(!filter.status || Object.hasOwn(statuses, filter.status), 'Unknown change type')
    check(typeof filter.query === 'string' && filter.query.length <= 240, 'Search within 240 characters.')
    const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean)
    const ids = words.filter((t) => t.startsWith('#')).map((t) => t.slice(1))
    const path = this.source.content ? undefined : words.find((t) => /^\d+\/\d+(?:\/-?\d+)?$/.test(t))
    const terms = words.filter((t) => t !== path && !t.startsWith('#'))
    for (const k of this.browse) {
      const item = this.comparison.get(k)
      if (filter.kind && filter.kind !== item.kind) continue
      if (filter.conversion && filter.conversion !== this.conversion(item)) continue
      const m = this.comparison.matches.get(item.key)!
      if (
        (filter.status && filter.status !== m.status) ||
        (filter.confidence && filter.confidence !== m.confidence)
      )
        continue
      if (filter.issues && !this.issues.has(item.key)) continue
      if (filter.selected && !this.decisions.has(item.key) && !this.issues.has(item.key)) continue
      if (ids.length && !ids.includes(item.id.toLowerCase())) continue
      if (path && item.file !== path && !item.file?.startsWith(path + '/') && !item.groups?.includes(path))
        continue
      if (terms.length) {
        const target = this.target(item.key)
        const words = [
          item.key,
          item.file,
          item.title,
          item.symbol,
          target?.symbol,
          target?.title,
          m.reason,
          this.converter.failures.get(item.key),
          item.conversion?.report.style,
          item.conversion?.report.notes.join(' '),
          this.issues.get(item.key),
          ...item.aliases.map((a) => a.name),
          this.assigned.get(item.key)?.symbol,
        ]
          .join(' ')
          .toLowerCase()
        if (!terms.every((t) => words.includes(t))) continue
      }
      yield item
    }
  }
  page(filter: Filter, offset: number): LibraryPage {
    check(Number.isSafeInteger(offset) && offset >= 0, 'Invalid page')
    const rows: ResultRow[] = [],
      counts: LibraryPage['counts'] = {},
      kinds: LibraryPage['kinds'] = {}
    let convertible = 0,
      converted = 0
    let total = 0,
      additions = 0,
      updates = 0
    for (const item of this.filtered(filter)) {
      const status = this.status(item)
      const conversion = this.conversion(item)
      const action = this.choices.get(item.key)?.action
      if (conversion === 'available' && action !== 'skip' && action !== 'reuse') convertible++
      if (conversion === 'converted') converted++
      if (!this.choices.has(item.key)) {
        if (status === 'new') additions++
        if (status === 'updated' && !this.comparison.matches.get(item.key)?.manual) updates++
      }
      counts[status] = (counts[status] ?? 0) + 1
      kinds[item.kind] = (kinds[item.kind] ?? 0) + 1
      if (total++ >= offset && rows.length < chunk) rows.push(this.row(item))
    }
    return { total, additions, updates, convertible, converted, rows, counts, kinds, summary: this.summary() }
  }
  summary(): SelectionSummary {
    let added = 0,
      updated = 0,
      required = 0
    let converted = 0,
      replacements = 0
    for (const { asset, choice, required: auto, motionUsers } of this.decisions.values()) {
      if (asset.conversion && choice.action !== 'reuse') converted++
      if (motionUsers?.length) replacements++
      if (choice.action === 'add') added++
      if (choice.action === 'update') updated++
      if (auto) required++
    }
    const problems = [...this.issues].slice(0, 50).map(([key, reason]) => ({ key, reason }))
    added += this.copies.length
    required += this.copies.length
    for (const copy of this.copies)
      if (copy.paint && this.source.items.get(copy.source)?.conversion) converted++
    return {
      choices: this.choices.size,
      added,
      updated,
      required,
      issues: this.issues.size,
      problems,
      converted,
      replacements,
    }
  }
  target(k: string) {
    const id = this.choices.get(k)?.target ?? this.comparison.matches.get(k)?.target
    return this.comparison.current(id)
  }
  projectArtwork(k: string) {
    const incoming = this.updates.get(k)
    return incoming ? this.source.items.get(incoming) : this.destination?.items.get(k)
  }
  change(change: ChangeChoice) {
    const dest = this.destination
    check(dest, 'Open a project to import assets.')
    if ('action' in change && change.action === 'deselectBlocked') {
      // A problem on a required asset also blocks each selected parent.
      // Traverse only chosen fields and leave skips and reuse bindings alone.
      const blocked = new Set(this.issues.keys())
      for (const key of blocked) {
        const current = this.decisions.get(key)
        if (current && current.choice.action !== 'reuse') this.choices.delete(key)
        for (const parent of this.source.referrers.get(key) ?? []) {
          if (blocked.has(parent)) continue
          const d = this.decisions.get(parent)
          if (!d || d.choice.action === 'reuse') continue
          if (!d.fields || d.asset.links.some((l) => l.key === key && d.fields!.has(l.field)))
            blocked.add(parent)
        }
      }
    } else if ('filter' in change) {
      check(['clear', 'add', 'update'].includes(change.action), 'Invalid bulk choice.')
      const list = [...this.filtered(change.filter)]
      for (const item of list) {
        const m = this.comparison.matches.get(item.key)!
        if (change.action === 'clear') this.choices.delete(item.key)
        else if (change.action === 'add' && m.status === 'new' && !this.choices.has(item.key))
          this.choices.set(item.key, { action: 'add' })
        else if (
          change.action === 'update' &&
          m.status === 'updated' &&
          !m.manual &&
          !this.choices.has(item.key)
        )
          this.choices.set(item.key, { action: 'update', target: m.target })
      }
    } else {
      const { choice, key } = change
      const item = this.comparison.get(key)
      if (!choice) this.choices.delete(key)
      else {
        const { action, fields, symbol, target } = choice
        let subject: string | undefined
        check(['add', 'update', 'reuse', 'skip'].includes(action), 'Invalid asset choice')
        check(
          symbol === undefined || (action === 'add' && typeof symbol === 'string' && validSymbol(symbol)),
          'Use 1–40 lowercase letters, digits or underscores, starting with a letter.',
        )
        check(
          !fields ||
            (Array.isArray(fields) &&
              fields.length <= 1024 &&
              fields.every((k) => typeof k === 'string' && /^\w{1,40}$/.test(k))),
          'Invalid field selection',
        )
        if (action === 'add') {
          const issue = copyIssue(dest, item)
          check(!issue, issue!)
          check(!item.map || !dest.items.has(key), 'This square already exists. Choose the layers to update.')
        } else if (action === 'update' || action === 'reuse') {
          const current = this.comparison.current(target)
          check(
            current &&
              current.kind === item.kind &&
              available(dest, current) &&
              (!item.map || current.id === item.id),
            'Choose a matching destination asset.',
          )
          if (action === 'update') {
            const issue = updateIssue(dest, item, current)
            check(!issue, issue!)
          } else if (item.unsupportedMotion) {
            check(
              item.kind === 'seq' && typeof choice.subject === 'string' && choice.subject,
              'Preview and approve the project animation on its sequence.',
            )
            const actor = subjectFor(this.source, item, choice.subject)
            this.motion.approve(this, item, current, actor)
            subject = actor!.key
          }
        }
        this.choices.set(key, {
          action,
          target: action === 'reuse' || action === 'update' ? target : undefined,
          fields,
          symbol,
          subject,
        })
      }
    }
    this.refresh()
  }
  private old: Resolve = (link) => {
    const target = this.comparison.current(link.key)
    if (link.index !== undefined)
      return this.existingFrames.get(target?.frames?.[link.index] ?? -1) ?? '?' + link.key
    return target?.symbol ?? '?' + link.key
  }
  binding(k: string) {
    const assigned = this.assigned.get(k)
    if (assigned) return assigned
    if (this.choices.get(k)?.action === 'add') return
    const dest = this.target(k)
    if (dest) return original(dest)
  }
  inspect: Resolve = (l) => {
    const value = this.binding(l.key)
    if (!value) return '[' + l.key + (l.index === undefined ? '' : '/' + l.index) + ']'
    if (l.index !== undefined) return this.frameNames.get(value.frames?.[l.index] ?? -1) ?? '?' + l.key
    return value.symbol
  }
  mapResolver(current: Asset) {
    return this.comparison.mapResolver(current, (k) =>
      this.choices.get(k)?.action === 'add' ? -1 : this.binding(k)?.id,
    )
  }
  changes(item: Asset, current: Asset) {
    const revision = +this.destination!.profile
    const after: Fields = item.map
      ? mappedLayers(item.map, this.mapResolver(current))
      : assetFields(this.source, item, (link) =>
          item.baked && link.key.startsWith('model:')
            ? '[private copy of ' + link.key + ']'
            : this.inspect(link),
        )
    const before = assetFields(this.destination!, current, this.old)
    if (item.fields && item.links.some(({ field }) => before[field] !== after[field])) {
      const equivalent = this.comparison.equivalentFields(item, current)
      for (const link of item.links)
        if (this.choices.has(link.key) || (item.baked && link.key.startsWith('model:')))
          equivalent.delete(link.field)
      for (const field of equivalent) after[field] = before[field]
    }
    return different(this.source, item, current, before, after).map((c) => {
      const locked = revisionIssue(revision, item.kind, c.field) ? 'Not supported in ' + revision : undefined
      return { ...c, locked, enabled: !locked && c.enabled }
    })
  }
  private effective(item: Asset, choice: Choice) {
    if (choice.action === 'reuse') return new Set<string>()
    if (choice.action === 'add') return item.map ? new Set(choice.fields ?? ['MAP', 'LOC']) : undefined
    const current = this.comparison.current(choice.target)!
    if (!item.map && !item.fields) return
    const changes = this.changes(item, current)
    return new Set(
      changes
        .filter((c) => !c.locked && (choice.fields ? choice.fields.includes(c.field) : c.enabled))
        .map((c) => c.field),
    )
  }
  private issue(k: string, reason: string) {
    if (!this.issues.has(k)) this.issues.set(k, reason)
  }
  refresh() {
    this.issues.clear()
    this.decisions.clear()
    this.updates.clear()
    this.assigned.clear()
    this.registrations.length = 0
    this.scenery.clear()
    this.copies.length = 0
    this.frameNames.clear()
    for (const [id, name] of this.existingFrames) this.frameNames.set(id, name)
    const queue = [...this.choices.keys()],
      queued = new Set(queue)
    // Breadth first traversal handles cyclic stack variants without recursion.
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i]
      if (this.decisions.has(k)) continue
      const asset = this.comparison.get(k)
      const explicit = this.choices.get(k)
      if (explicit?.action === 'skip') continue
      const choice: Choice = explicit ?? { action: 'add' }
      const fields = this.effective(asset, choice)
      this.decisions.set(k, { asset, choice, required: !explicit, fields })
      if (choice.action === 'reuse') continue
      if (choice.action === 'update') {
        const other = this.updates.get(choice.target!)
        if (other) this.issue(k, 'Another selection also replaces this asset · ' + other)
        this.updates.set(choice.target!, k)
        if (fields && !fields.size) this.issue(k, 'Select at least one changed field or layer.')
      }
      if (choice.action === 'add' && asset.map && (!fields?.has('MAP') || !fields.has('LOC')))
        this.issue(k, 'A new square needs terrain and scenery.')
      for (const link of asset.links) {
        if (fields && !fields.has(link.field)) continue
        const dep = this.source.items.get(link.key)
        if (!dep) {
          this.issue(k, 'Missing ' + link.field + ' reference · ' + link.key)
          continue
        }
        const m = this.comparison.matches.get(link.key)!,
          pick = this.choices.get(link.key)
        if (asset.baked && dep.kind === 'model') {
          // This model is an input to a private copy, never an implicit
          // replacement for a shared project model.
          const message =
            pick?.action === 'skip' || pick?.action === 'reuse'
              ? 'Clear the skip or reuse choice to make a private colour variant.'
              : dep.error
          if (message) {
            this.issue(link.key, message)
            this.issue(k, 'Resolve the model for this colour variant · ' + label(dep))
          }
          continue
        }
        if (pick && pick.action !== 'skip') continue
        if (m.target) continue
        if (m.status === 'new' && !pick) {
          if (!queued.has(link.key)) {
            queue.push(link.key)
            queued.add(link.key)
          }
        } else {
          this.issue(
            link.key,
            'Required by ' +
              label(asset) +
              '. ' +
              (m.status === 'ambiguous' ? 'Choose a match or a separate copy.' : m.reason),
          )
          this.issue(k, 'Resolve ' + link.field + ' · ' + label(dep))
        }
      }
    }
    if (!this.decisions.size) return
    this.reserve()
    for (const [k, d] of this.decisions) {
      if (d.choice.action === 'reuse') continue
      try {
        this.allocate(d)
      } catch (e) {
        this.issue(k, problem(e))
      }
    }
    this.checkMedia()
    for (const [k, d] of this.decisions) {
      if (d.choice.subject) {
        const target = this.comparison.current(d.choice.target)!
        // An approval alone writes nothing. Count it only when a selected
        // definition actually uses this sequence in a chosen field.
        d.motionUsers = []
        for (const parent of this.source.referrers.get(k) ?? []) {
          const actor = this.decisions.get(parent)
          if (!actor || actor.choice.action === 'reuse') continue
          if (!actor.fields || actor.asset.links.some((l) => l.key === k && actor.fields!.has(l.field)))
            d.motionUsers.push(actor.asset)
        }
        if (!d.motionUsers.length) continue
        try {
          this.motion.checkApproval(this, d.asset, target, this.source.items.get(d.choice.subject))
          for (const actor of d.motionUsers) this.motion.validate(this, target, actor)
        } catch (e) {
          this.issue(k, problem(e))
        }
      }
      if (d.choice.action === 'reuse') continue
      if (d.asset.fields && !this.issues.has(k)) {
        const values = { ...this.assigned.get(k)?.current?.fields }
        if (d.fields) {
          for (const name of d.fields)
            if (name !== 'models') {
              if (d.asset.fields[name] === undefined) delete values[name]
              else values[name] = d.asset.fields[name]
            }
        }
        try {
          checkFields(+this.destination!.profile, d.asset.kind, d.fields ? values : d.asset.fields)
          if (d.asset.baked) this.arrangePaint(d, values)
        } catch (e) {
          this.issue(k, problem(e))
        }
      }
      if (
        d.asset.kind === 'loc' &&
        d.asset.parts?.length &&
        (!d.fields || d.fields.has('models')) &&
        !this.issues.has(k)
      ) {
        try {
          this.arrange(d.asset)
        } catch (e) {
          this.issue(k, problem(e))
        }
      }
      for (const l of d.asset.links) {
        if (d.fields && !d.fields.has(l.field)) continue
        if (d.asset.baked && l.key.startsWith('model:')) continue
        const id = this.binding(l.key)
        if (!id) this.issue(k, 'Missing match for ' + l.key)
        else if (l.index !== undefined && id.frames?.[l.index] === undefined)
          this.issue(k, 'Missing matching frame for ' + l.key)
        else if (d.asset.components && id.id >= 65280) this.issue(k, 'Widget reference exceeds 65279.')
        else if (d.asset.map && l.shape !== undefined) {
          const shape = l.shape === 11 ? 10 : l.shape >= 5 && l.shape <= 8 ? 4 : l.shape
          const next = this.decisions.get(l.key)
          const model = next?.choice.action === 'add' || next?.fields?.has('models') ? next.asset : id.current
          if (model?.parts?.length && !model.parts.some((p) => p.shape === shape))
            this.issue(k, 'Missing shape ' + shape + ' on ' + l.key)
        }
      }
    }
  }
  private checkMedia() {
    const sprites = [...this.decisions.values()].filter(
      (d) => d.asset.kind === 'sprite' && d.choice.action !== 'reuse' && !this.issues.has(d.asset.key),
    )
    if (!sprites.length) return
    const hash = (name: string) => jagHash(name + '.dat')
    const names = new Set(['index', 'back', ...framePieces].map(hash))
    let bytes = 0
    for (const row of this.destination!.items.values())
      if (row.kind === 'sprite' && row.symbol) {
        names.add(hash(row.symbol))
        bytes += spriteIndexBytes(row, row.symbol)
      }
    const changes = sprites.map(({ asset }) => {
      const { symbol, current } = this.assigned.get(asset.key)!
      const delta = spriteIndexBytes(asset, symbol) - (current ? spriteIndexBytes(current, symbol) : 0)
      return { key: asset.key, symbol, delta, create: !current }
    })
    // Make space from shrinking replacements before considering additions.
    for (const { key, symbol, delta, create } of changes.sort(
      (a, b) => Math.min(a.delta, 0) - Math.min(b.delta, 0),
    )) {
      if (create && names.has(hash(symbol)))
        this.issue(key, 'Reserved or duplicate media name. Choose another sprite symbol.')
      else if (bytes + delta > 65535 && delta > 0)
        this.issue(key, 'The shared sprite index exceeds 65,535 bytes. Select fewer or smaller sheets.')
      else {
        names.add(hash(symbol))
        bytes += delta
      }
    }
  }
  private arrangePaint(decision: Decision, values: Fields) {
    const { asset, fields } = decision
    const parts = asset.links.filter((l) => l.key.startsWith('model:'))
    if (fields) {
      if (!parts.some((l) => fields.has(l.field)) && ![...fields].some((k) => /^re(col|tex)/.test(k))) return
      check(
        parts.every((l) => fields.has(l.field)) && !Object.keys(values).some((k) => /^re(col|tex)/.test(k)),
        'Select all painted model fields and remove the old colour and texture pairs together.',
      )
    }
    if (asset.kind === 'loc') return // Shape suffixes are allocated together by arrange().
    const names = (decision.painted = new Map<string, string>())
    for (const part of parts) {
      if (names.has(part.key)) continue
      const symbol = this.unique('model', this.assigned.get(asset.key)!.symbol.slice(0, 28) + '_paint')
      this.register('model', symbol)
      names.set(part.key, symbol)
      this.copies.push({ source: part.key, symbol, paint: asset.baked })
    }
  }
  // A loc model field makes the compiler collect *all* shape suffixes
  // present for that stem. Isolate incompatible families with reviewed copies.
  private arrange(item: Asset) {
    const parts = item.parts!.map(({ id, shape }) => {
      const k = this.source.ref('model', id),
        symbol = item.baked ? k : this.binding(k)?.symbol
      check(symbol, 'Missing scenery model ' + id)
      const suffix = suffixes[shape]
      return {
        key: k,
        symbol,
        shape,
        suffix,
        base: symbol.endsWith(suffix) ? symbol.slice(0, symbol.length - suffix.length) : '',
      }
    })
    const names = this.taken.get('model')!
    const stems = new Set(parts.map((p) => p.base))
    const fits =
      !item.baked &&
      [...stems].every(
        (base) =>
          base &&
          suffixes.every(
            (suffix, shape) =>
              names.has((base + suffix).toLowerCase()) ===
              parts.some((p) => p.base === base && p.shape === shape),
          ),
      )
    let result = [...stems]
    if (!fits || new Set(parts.map((p) => p.symbol + '/' + p.shape)).size !== parts.length) {
      result = []
      const groups = new Map<number, Set<number>>()
      for (const p of parts) {
        let index = 0
        while (groups.get(index)?.has(p.shape)) index++
        if (!groups.has(index)) {
          const stem = (sceneryPrefix(this.source) + item.id)
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, '_')
            .slice(0, 30)
          let base = stem,
            n = 1
          while (suffixes.some((s) => !this.free('model', base + s))) base = stem + 'm' + n++
          result.push(base)
          groups.set(index, new Set())
        }
        groups.get(index)!.add(p.shape)
        const symbol = result[index] + p.suffix
        const assigned = this.assigned.get(p.key)
        // Give an otherwise unused new part its final shape suffix in the
        // first place. Shared models and explicit names need an isolated copy.
        if (
          !item.baked &&
          assigned?.registration &&
          this.decisions.get(p.key)?.required &&
          this.source.referrers.get(p.key)?.size === 1 &&
          parts.filter((part) => part.key === p.key).length === 1
        ) {
          names.delete(assigned.symbol)
          assigned.registration.symbol = assigned.symbol = symbol
          names.add(symbol)
        } else {
          this.register('model', symbol)
          this.copies.push({ source: p.key, symbol, paint: item.baked })
        }
      }
    }
    check(
      result.length <= (Number(this.destination!.profile) < 254 ? 1 : 5),
      'Too many model groups for this revision.',
    )
    this.scenery.set(item.key, result)
  }
  private reserve() {
    const c = this.destination!
    this.next.clear()
    this.taken.clear()
    this.families.clear()
    this.suffixNumbers.clear()
    for (const [pack, ids] of c.packs) {
      let next = 0
      for (const id of ids.values()) next = Math.max(next, id + 1)
      this.next.set(pack, next)
      this.taken.set(pack, new Set([...ids.keys()].map((n) => n.toLowerCase())))
    }
    this.taken.set('sprite', new Set())
    for (const row of c.items.values()) {
      if (row.symbol) this.taken.get(packFor(row.kind))?.add(row.symbol.toLowerCase())
      if (row.kind === 'loc')
        for (const [field, value] of Object.entries(row.fields ?? {}))
          if (/^model\d*$/.test(field)) this.families.add(value.toLowerCase())
    }
  }
  private free(pack: string, name: string) {
    if (this.taken.get(pack)?.has(name)) return false
    // Adding tree_1 would silently give an existing tree a wall shape.
    if (
      pack === 'model' &&
      suffixes.some((s) => name.endsWith(s) && this.families.has(name.slice(0, name.length - s.length)))
    )
      return false
    return true
  }
  private unique(pack: string, stem: string) {
    if (this.free(pack, stem)) return stem
    const prefix = stem.slice(0, 32) + '_',
      key = pack + ':' + prefix
    let n = this.suffixNumbers.get(key) ?? 1
    while (!this.free(pack, prefix + n)) n++
    this.suffixNumbers.set(key, n + 1)
    return prefix + n
  }
  private register(pack: string, symbol: string) {
    const id = this.next.get(pack)
    check(id !== undefined, 'Missing ' + pack + '.pack')
    check(this.free(pack, symbol.toLowerCase()), 'Symbol is already reserved · ' + symbol)
    const max = maxId(pack, Number(this.destination!.profile))
    check(
      id <= max,
      pack +
        '.pack has no free IDs below ' +
        (max + 1) +
        '. Match to an existing asset or reduce the selection.',
    )
    this.next.set(pack, id + 1)
    this.taken.get(pack)!.add(symbol.toLowerCase())
    this.registrations.push({ pack, id, symbol })
    return id
  }
  private allocate({ asset, choice }: Decision) {
    const c = this.destination!,
      early = c.profile === '225'
    if (asset.kind === 'synth' && Number(c.profile) < 274) convertSynth(asset.bytes!, false)
    if (choice.action === 'update') {
      const current = this.comparison.current(choice.target)!
      if (early && asset.frames && current.base !== undefined) {
        const other = [...c.items.values()].find(
          (x) => x.kind === 'animset' && x.base === current.base && x !== current,
        )
        check(!other, 'The existing skeleton is shared with other frames. Import a separate set.')
      }
      this.assigned.set(asset.key, original(current))
      return
    }
    if (asset.map) {
      if (!early) {
        this.register('map', asset.id)
        this.register('map', 'l' + asset.id.slice(1))
      }
      this.assigned.set(asset.key, { symbol: asset.id, id: -1 })
      return
    }
    const pack = early && asset.frames ? 'base' : packFor(asset.kind)
    const symbol = choice.symbol ?? this.unique(pack, suggested(asset, this.source))
    check(validSymbol(symbol) && this.free(pack, symbol), 'Choose a unique symbol · ' + symbol)
    let id = -1
    if (pack === 'sprite') this.taken.get(pack)!.add(symbol)
    else id = this.register(pack, symbol)
    let frames
    if (asset.frames) {
      if (!early)
        check(
          this.register('base', this.unique('base', 'base_' + id)) === id,
          'Animation and skeleton packs are misaligned.',
        )
      frames = asset.frames.map(() => {
        const name = this.unique('anim', 'anim_' + this.next.get('anim'))
        const n = this.register('anim', name)
        this.frameNames.set(n, name)
        return n
      })
    }
    if (asset.components)
      for (const component of asset.components) this.register('interface', symbol + ':' + component.name)
    const registration = pack === 'model' ? this.registrations.at(-1) : undefined
    this.assigned.set(asset.key, { id, symbol, frames, registration })
  }
}
