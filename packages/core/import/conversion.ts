import { check, problem } from '../../cache/checks.ts'
import { hsl15 } from '../../formats/colour.ts'
import { paintWarnings } from '../../formats/import/config.ts'
import { fitModel } from '../../formats/import/simplify.ts'
import { usesColour, usesMaterial } from '../../formats/import/model.ts'
import { averageColour, fitGraphic, paintMaterial } from '../../formats/import/palette.ts'
import { fitMotion } from '../../formats/import/animation.ts'
import {
  animation,
  definition,
  graphic,
  key,
  model,
  type Asset,
  type Catalog,
  type Progress,
} from './catalog.ts'
import { available, type Comparison } from './matching.ts'
import { revisionIssue } from './fields.ts'
import type { Selection } from './selection.ts'
import type { ConversionRequest, ConversionResult } from './api.ts'
import { ProjectStyle } from './style.ts'
import { fingerprint } from '../backups.ts'

const losses: Record<string, string> = {
  'Particle or billboard data': 'Particles and billboards omitted',
  'Sub-unit HD coordinates': 'Coordinates rounded to whole client units',
  'Procedural texture mapping': 'Procedural texture mapping removed',
  'Geometry exceeds client buffers': 'Reduced to fit classic model buffers',
  'Nonlegacy face type': 'Modern face types reduced to classic shading',
  'Extended model metadata': 'Extended model metadata omitted',
  'More than 64 texture axes': 'Extra texture axes removed',
  'Alpha or visible transparency key': 'Reserved magenta for transparency',
  'Procedural HD material': 'Procedural effects omitted',
}

function protectedColours(c: Catalog, item: Asset) {
  const result = new Set<number>()
  for (const k of c.referrers.get(item.key) ?? []) {
    const owner = c.items.get(k)!
    for (const [source] of owner.hd?.paint?.pairs ?? owner.baked?.pairs ?? []) result.add(source)
    const fields = owner.fields
    if (!fields) continue
    for (let i = 1; i <= 9; i++) {
      const a = Number(fields['recol' + i + 's']),
        b = Number(fields['recol' + i + 'd'])
      if (!Number.isInteger(a) || !Number.isInteger(b)) continue
      result.add((owner.kind === 'obj' || owner.kind === 'npc') && a < 100 && b < 100 ? a : hsl15(a))
    }
  }
  return result
}

function cost(item: Asset) {
  return (
    (item.faceMaterials?.byteLength ?? 0) +
    (item.bytes?.length ?? (item.image ? item.image.width * item.image.height * item.image.count * 4 : 0))
  )
}

// One converter belongs to one scanned source and destination snapshot. A staged
// result becomes visible only when the cancellable operation has finished.
export class Converter {
  private styles?: ProjectStyle
  private materialColours = new Map<number, number>()
  private cache = new Map<string, Asset>()
  private defaults = new Map<string, NonNullable<Asset['hd']> & { omit: string[] }>()
  private size = 0
  readonly failures = new Map<string, string>()
  constructor(comparison: Comparison) {
    const { source, target } = comparison
    if (!target || source.content || source.profile === 'legacy' || +target.profile >= 254) return
    // An otherwise readable item may depend on lighting or scaling added
    // after the target revision. Keep these losses local to this comparison.
    for (const item of source.items.values()) {
      if (!item.fields || (item.kind !== 'obj' && item.kind !== 'npc')) continue
      if (item.error && !item.hd) continue
      if (comparison.matches.get(item.key)?.status !== 'incompatible') continue
      const omit = Object.keys(item.fields).filter(
        (k) =>
          revisionIssue(+target.profile, item.kind, k) &&
          /^(ambient|contrast|resize[xyz]|headicon|alwaysontop|turnspeed)$/.test(k),
      )
      if (!omit.length) continue
      this.defaults.set(item.key, {
        ...item.hd,
        omit,
        reasons: [
          ...(item.hd?.reasons ?? []),
          'Use Content ' + target.profile + ' defaults for unsupported settings · ' + omit.join(', '),
        ],
      })
    }
  }
  features(item: Asset) {
    if (item.conversion || item.unreadable) return
    return this.defaults.get(item.key) ?? item.hd
  }
  private material(source: Catalog, id: number) {
    let colour = this.materialColours.get(id)
    if (colour !== undefined) return colour
    const asset = source.items.get(key('texture', id))
    const texture = asset?.conversion?.original ?? asset
    colour = texture?.average ?? (texture?.graphic ? averageColour(texture.graphic()) : undefined)
    check(
      colour !== undefined,
      'Cannot determine the colour of material ' + id + '. Choose an existing model or skip.',
    )
    this.materialColours.set(id, colour)
    return colour
  }
  private convert(s: Selection, original: Asset, reference?: Asset): Asset {
    const hd = this.features(original)!
    const cacheKey = original.key + '/' + (reference?.key ?? '')
    const hit = this.cache.get(cacheKey)
    if (hit) return { ...hit, aliases: original.aliases }
    const notes = hd.reasons
      .filter((r) => r !== paintWarnings.colour && r !== paintWarnings.material)
      .map((r) => losses[r] ?? r)
    const converted: Asset = { ...original, hd: undefined, error: undefined, unreadable: false }
    const swatch = original.kind === 'texture' && !original.graphic ? original.average : undefined
    const sample = reference ?? (swatch !== undefined ? this.styles!.material(swatch) : undefined)
    const style = this.styles!.forAsset(s.source, original, sample)
    if (hd.geometry) {
      const result = fitModel(
        original.bytes!,
        hd.geometry,
        style,
        protectedColours(s.source, original),
        (id) => this.material(s.source, id),
        [...(s.source.referrers.get(original.key) ?? [])].some((k) => {
          const owner = s.source.items.get(k)!
          return owner.hd?.paint?.textures || owner.baked?.textures
        }),
      )
      notes.unshift(...result.notes)
      notes.push('Project target · ' + style.faces + ' faces · ' + style.colours + ' colours')
      Object.assign(converted, model(result.bytes))
      converted.faceMaterials = result.faceMaterials
      converted.links = []
      converted.size = result.bytes.length
    } else if (original.graphic || swatch !== undefined) {
      const image = original.graphic?.() ?? paintMaterial(swatch!, style.side, sample?.graphic?.())
      const side = original.kind === 'texture' ? style.side : undefined
      const result = fitGraphic(image, style.colours, style.palette, side)
      const entry = graphic(original.kind, () => result.image)
      check(!entry.error, entry.error!)
      Object.assign(converted, entry)
      converted.size = undefined
      if (side && side !== image.width) notes.push('Resampled to ' + side + ' × ' + side)
      if (result.alpha) notes.push('Partial alpha reduced to visible or transparent per frame')
      if (swatch !== undefined)
        notes.unshift(
          sample
            ? 'Average material colour with shading from ' + style.description
            : 'Solid tile using the average material colour',
        )
      else notes.unshift(original.image!.colors + ' → ' + entry.image.colors + ' palette entries')
    } else if (original.frames) {
      Object.assign(converted, animation(fitMotion(original.bytes!, style.step), original.frames))
      notes.push(
        'Kept all ' + original.frames.length + ' frames and delays · angle step ' + style.step + '/256 turn',
      )
      converted.size = converted.bytes!.length
    } else {
      check(original.fields && !reference, 'No style reference for a definition')
      const fields = { ...original.fields }
      for (const k of this.defaults.get(original.key)?.omit ?? []) delete fields[k]
      converted.fields = fields
      converted.digest = definition(original.kind, fields, original.parts).digest
      if (hd.paint?.bake) {
        const averages = new Map<number, number>()
        const paint = hd.paint
        const keys = new Set(paint.pairs.map(([s]) => s))
        let used = false
        const links = original.links.slice()
        for (const link of original.links) {
          if (!link.key.startsWith('model:')) continue
          const row = s.source.items.get(link.key)
          const part = row?.conversion?.original ?? row
          check(part?.model && (!part.error || part.hd), 'Missing paintable geometry for ' + link.key)
          used ||=
            usesColour(part.bytes!, part.model, part.hd?.geometry, keys) ||
            (!!paint.textures && usesMaterial(part.model, part.hd?.geometry, paint.textures))
          if (part.hd) {
            for (const [from, to] of paint.textures ?? []) {
              if (to !== 65535 && part.links.some((l) => l.key === key('texture', from)))
                averages.set(from, this.material(s.source, to))
            }
          } else {
            // The original model will not be allocated. Carry its texture
            // dependencies on the owner, after applying material switches.
            for (const id of part.model.materials) {
              const to = paint.textures?.get(id) ?? id
              if (to !== 65535) links.push({ field: link.field, key: key('texture', to) })
            }
          }
        }
        if (used) {
          converted.links = links
          converted.baked = { ...paint, averages }
          converted.digest = fingerprint(
            JSON.stringify([converted.digest, paint.pairs, [...(paint.textures ?? [])]]),
          )
          notes.unshift(paint.textures?.size ? paintWarnings.material : paintWarnings.colour)
          notes.push(
            'Resolve any incompatible models under Dependencies. Each private copy uses its own model ID.',
          )
        } else {
          notes.unshift('Omitted unused substitutions. No source faces use these colours or materials.')
        }
      }
    }
    if (style.examples) notes.push('Compared with ' + style.examples)
    converted.conversion = {
      original,
      report: {
        reference: reference?.key,
        style: original.fields
          ? 'Content ' + s.destination!.profile + ' · classic definition'
          : style.description,
        notes,
      },
    }
    if (this.cache.size === 32) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(cacheKey, converted)
    return converted
  }
  async run(s: Selection, request: ConversionRequest, progress: Progress): Promise<ConversionResult> {
    const dest = s.destination
    check(dest && !s.source.content && s.source.profile !== 'legacy', 'Open a JS5 source for import.')
    const bulk = 'filter' in request
    const discard = request.discard === true
    const rows = bulk
      ? [...s.filtered(request.filter)].filter((row) => {
          const action = s.choices.get(row.key)?.action
          return discard ? !!row.conversion : !!this.features(row) && action !== 'skip' && action !== 'reuse'
        })
      : [s.comparison.get(request.key)]
    const reference = !bulk && request.reference ? s.comparison.current(request.reference) : undefined
    if (!bulk && request.reference) {
      check(
        reference &&
          reference.kind === rows[0].kind &&
          !reference.error &&
          available(dest, reference) &&
          (reference.model?.faces || reference.graphic || reference.frames),
        'Choose a usable project asset of the same type.',
      )
    }
    if (!discard && !this.styles && rows.length) {
      const styles = new ProjectStyle(dest)
      await styles.index(progress)
      this.styles = styles
    }
    const changes: Asset[] = []
    const errors = new Map<string, string>()
    let size = this.size
    for (const [i, item] of rows.entries()) {
      await progress.tick(
        discard ? 'Discarding conversions' : 'Converting to Content ' + dest.profile,
        i + 1,
        rows.length,
      )
      const original = item.conversion?.original ?? item
      check(this.features(original), 'Only incompatible JS5 artwork can be converted.')
      check(!discard || item.conversion, 'No conversion to discard.')
      let replacement
      try {
        replacement = discard ? original : this.convert(s, original, reference)
      } catch (e) {
        errors.set(item.key, problem(e))
        continue
      }
      size += (discard ? 0 : cost(replacement)) - (item.conversion ? cost(item) : 0)
      check(size <= 512 * 1024 ** 2, 'Converted assets exceed 512 MiB. Use a smaller selection.')
      changes.push(replacement)
    }
    progress.signal.throwIfAborted()
    for (const row of changes) {
      s.source.replace(row)
      this.failures.delete(row.key)
      const pick = s.choices.get(row.key)
      if (pick && (pick.action === 'add' || pick.action === 'update')) s.choices.delete(row.key)
    }
    for (const [k, message] of errors) this.failures.set(k, message)
    this.size = size
    s.comparison.reconsider(changes.map((row) => row.key))
    s.refresh()
    return { changed: changes.length, failed: errors.size, firstIssue: errors.values().next().value }
  }
}
