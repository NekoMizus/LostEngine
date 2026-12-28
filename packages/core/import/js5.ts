import { check, jsHash, problem } from '../../cache/checks.ts'
import { cacheDefinition, definitionLayout, RecordFailure, type Js5Profile } from '../../cache/definitions.ts'
import { checkProfile, type DiskCache } from '../../cache/disk.ts'
import { js5Frame, skeleton } from '../../formats/import/animation.ts'
import { config, movement } from '../../formats/import/config.ts'
import { sheet, textureSource } from '../../formats/import/graphic.ts'
import { ob2 } from '../../formats/import/model.ts'
import { panel } from '../../formats/import/panel.ts'
import { fontCells, fontNames as fontSlots, titleNames } from '../../formats/import/title.ts'
import { unpackTrack } from '../../formats/import/track.ts'
import { fingerprint } from '../backups.ts'
import {
  Catalog,
  Progress,
  background,
  chunks,
  definition,
  frameGroup,
  graphic,
  key,
  model,
  sound,
  type Entry,
} from './catalog.ts'
import { widgets } from './content.ts'
import { layers, type MapSource } from './maps.ts'
import type { AssetKind } from './api.ts'

type Group = ReturnType<DiskCache['payloads']>
function metadata(archive: number, id: number, { group, files }: Group, index = 0) {
  return {
    archive,
    groupHash: group.name,
    fileHash: group.names?.[index],
    size: files[index]?.length,
    file: archive + '/' + id + '/' + group.files[index],
  }
}
const configKinds: Record<string, AssetKind> = {
  kit: 'idk',
  spot: 'spotanim',
  overlay: 'flo',
  underlay: 'flo',
  param: 'other',
  struct: 'other',
  enum: 'other',
}
function configuration(
  c: Catalog,
  profile: Js5Profile,
  a: number,
  g: number,
  p: Group,
  i: number,
  motions: Map<number, ReturnType<typeof movement>>,
) {
  const layout = definitionLayout(profile, a, g)
  if (!layout) return
  const kind = configKinds[layout.kind] ?? (layout.kind as AssetKind)
  const number = layout.base + p.group.files[i]
  const id = (kind === 'flo' ? layout.kind[0] : kind === 'other' ? layout.kind + '/' : '') + number
  const data = p.files[i],
    info = { kind, id, ...metadata(a, g, p, i) }
  try {
    check(kind !== 'other', 'No editable source equivalent for ' + layout.kind)
    const { fields, parts, metadata } = config(kind === 'flo' ? layout.kind : kind, data, profile, motions)
    const stats =
      metadata && Object.keys(metadata).length
        ? Object.fromEntries(
            Object.entries(metadata).map(([name, value]) => ['Source only · ' + name, value]),
          )
        : undefined
    const warning = stats ? 'Revision-specific metadata stays in the source. See Properties.' : undefined
    c.add({ ...info, ...definition(kind, fields, parts), stats, warning })
  } catch (e) {
    let decoded
    let unreadable = false
    try {
      decoded = cacheDefinition(layout.kind, number, data, profile)
    } catch (reason) {
      if (reason instanceof RecordFailure) {
        decoded = reason.partial
        unreadable = reason.status === 'damaged'
      }
    }
    c.add({
      ...info,
      title: decoded?.name || undefined,
      stats: decoded?.fields,
      digest: fingerprint(data),
      error: problem(e),
      unreadable,
    })
  }
}

const slots = new Map([...fontSlots, ...titleNames].map((symbol) => [jsHash(symbol), symbol]))
const primary: Record<number, AssetKind> = {
  0: 'animset',
  3: 'interface',
  4: 'synth',
  5: 'map',
  6: 'song',
  7: 'model',
  8: 'sprite',
  9: 'texture',
  10: 'title',
  11: 'jingle',
}
function mapNames() {
  const names = new Map<number, string>()
  for (let x = 0; x < 256; x++)
    for (let z = 0; z < 256; z++)
      for (const prefix of ['m', 'l']) {
        const name = prefix + x + '_' + z,
          hash = jsHash(name)
        names.set(hash, names.has(hash) ? '' : name)
      }
  return names
}
function animations(c: Catalog, bases: Map<number, Buffer>, g: number, p: Group) {
  const info: Entry = {
    kind: 'animset',
    id: String(g),
    ...metadata(0, g, p),
    file: '0/' + g,
    size: p.files.reduce((n, b) => n + b.length, 0),
  }
  try {
    check(p.files.length && g < 65536, 'Unsupported frame group')
    const frames = p.files.map((b, i) => {
      const id = p.group.files[i]
      check(id < 65536, 'Unsupported frame ID')
      return js5Frame(b, bases, g * 65536 + id, c.profile)
    })
    for (const [i, set] of chunks(frames).entries()) {
      c.attempt({ ...info, id: i ? g + '_' + i : String(g) }, () => frameGroup(set))
    }
  } catch (e) {
    const frames = p.group.files.map((id) => g * 65536 + id)
    c.add({ ...info, frames, error: problem(e), stats: { Frames: String(frames.length) } })
  }
}

export async function js5Catalog(
  cache: DiskCache,
  profile: Js5Profile,
  keys: Map<string, number[]>,
  progress: Progress,
) {
  checkProfile(profile)
  const c = new Catalog(profile)
  const bases = new Map<number, Buffer>(),
    fontNames = new Map<number, string>()
  const motions = new Map<number, ReturnType<typeof movement>>()
  const maps = new Map<string, MapSource>(),
    names = mapNames()
  const split = profile === '681' || profile === '500'
  let total = 0
  const archives = [1, 0, 8, 9, 10, 7, 4, 6, 11, 2, ...(split ? [16, 17, 18, 19, 20, 21, 22] : []), 3, 5]
  for (const a of archives) {
    if (!cache.info.archives.includes(a)) continue
    await progress.tick('Reading JS5 archive ' + a, 0, undefined, true)
    let index, refs
    try {
      index = cache.index(a)
      refs = cache.reference(a)
    } catch (e) {
      c.add({ kind: 'other', id: 'archive/' + a, unreadable: true, error: problem(e) })
      continue
    }
    let count = 0
    for (const [g, ref] of refs) {
      await progress.tick('Reading JS5 archive ' + a, ++count, refs.size)
      if (a === 10 && ref.name !== jsHash('title.jpg')) continue
      const kind = primary[a] ?? 'other'
      const name = a === 5 ? names.get(ref.name ?? 0) : undefined
      if (name && !maps.has(name.slice(1))) maps.set(name.slice(1), {})
      const layers = name ? maps.get(name.slice(1)) : undefined
      if (layers) (layers.groups ??= []).push(a + '/' + g)
      const motion = profile === '681' && a === 2 && g === 32
      const skipConfig = (a === 2 || a >= 16) && !motion && !definitionLayout(profile, a, g)
      if (skipConfig || (a === 5 && !layers)) {
        c.add({
          kind: 'other',
          archive: a,
          groupHash: ref.name,
          id: a + '/' + g,
          file: a + '/' + g,
          error: 'No editable layout for this group',
          stats: { Files: String(ref.files.length) },
        })
        continue
      }
      const supplied = keys.get([a, g, ref.name].join('/')) ?? keys.get([a, g, ''].join('/'))
      let p: Group
      try {
        p = cache.payloads(a, g, index, refs, supplied)
        check(p.files.length, 'Empty group')
      } catch (e) {
        const error =
          a === 5 && name?.startsWith('l') && !supplied
            ? 'Scenery could not be read. Load the matching OpenRS2 keys. ' + problem(e)
            : problem(e)
        if (layers) layers.warning = error
        else
          c.add({
            kind,
            id: kind === 'other' ? a + '/' + g : String(g),
            archive: a,
            groupHash: ref.name,
            file: a + '/' + g,
            error,
            unreadable: true,
          })
        continue
      }
      for (const b of p.files) total += b.length
      check(total <= 1536 * 1024 ** 2, 'JS5 source exceeds the decoded size limit.')
      const b = p.files[0]
      const info: Entry = { kind, id: String(g), ...metadata(a, g, p) }
      if (a === 1) {
        try {
          bases.set(g, skeleton(b, profile))
        } catch (e) {
          c.add({ ...info, id: 'base/' + g, error: problem(e) })
        }
      } else if (a === 0) animations(c, bases, g, p)
      else if (a === 3) {
        let issue: string | undefined
        const components = p.files.map((data, i) => {
          const name = 'com_' + ref.files[i]
          try {
            return { name, fields: panel(data, fontNames) }
          } catch (e) {
            issue ??= problem(e)
            return { name, fields: { type: 'unknown' } }
          }
        })
        c.add({ ...info, file: a + '/' + g, ...widgets(components, issue) })
      } else if (a === 5) {
        if (layers && name) {
          const part = name[0] as 'm' | 'l'
          if (layers[part]) layers.warning = 'Duplicate map layer'
          else layers[part] = b
        }
      } else if (a === 8) {
        const slot = ref.name === undefined ? undefined : slots.get(ref.name)
        const font = slot && fontSlots.includes(slot)
        if (slot) {
          info.kind = font ? 'font' : 'title'
          info.id = slot.replace(/_full$/, '')
          info.title = slot
          if (font) fontNames.set(g, slot)
        }
        c.attempt(info, () => {
          check(p.files.length === 1, 'Multiple files for one image')
          return graphic(info.kind, () => (font ? fontCells(sheet(b)) : sheet(b)))
        })
      } else if (a === 10) {
        if (p.files.length === 1) await background(c, b, info.file!)
        else c.add({ ...info, error: 'Multiple files for one title background' })
      } else if (a === 9) {
        for (const [i, data] of p.files.entries()) {
          const id = String(profile === '681' ? g : ref.files[i])
          c.attempt({ kind, id, ...metadata(a, g, p, i) }, () => {
            check(profile !== '681', 'Procedural HD material')
            const sprite = c.items.get(key('sprite', textureSource(data)))
            check(sprite?.graphic, 'Missing texture sprite')
            return graphic(kind, sprite.graphic)
          })
        }
      } else if (a === 2 || a >= 16) {
        for (let i = 0; i < p.files.length; i++) {
          if (!(i % 256)) await progress.tick('Decoding JS5 definitions', i, p.files.length)
          if (motion) {
            try {
              motions.set(ref.files[i], movement(p.files[i]))
            } catch {
              /* Report any unresolved binding on the referring NPC. */
            }
          } else configuration(c, profile, a, g, p, i, motions)
        }
      } else
        c.attempt(info, () => {
          check(p.files.length === 1, 'Multiple files for one asset')
          if (a === 7) {
            const { bytes, error } = ob2(b, profile)
            const entry = model(bytes)
            return { ...entry, error, digest: error ? fingerprint(b) : entry.digest }
          }
          return sound(kind, a === 4 ? b : unpackTrack(b))
        })
    }
  }
  let i = 0
  for (const [name, data] of maps) {
    await progress.tick('Decoding JS5 maps', ++i, maps.size)
    const id = 'm' + name
    c.attempt({ kind: 'map', id, file: '5/' + id, groups: data.groups }, () => layers(id, data, profile))
  }
  check(c.items.size, 'No supported archive indexes found in this cache.')
  return c
}
