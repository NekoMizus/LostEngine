import { crc32, gunzipSync } from 'node:zlib'
import { check, jagHash, problem } from '../../cache/checks.ts'
import { jagFiles, Reader } from '../../cache/container.ts'
import type { DiskCache } from '../../cache/disk.ts'
import { config } from '../../formats/import/config.ts'
import { fontNames, titleNames, framePieces, gameFrame } from '../../formats/import/title.ts'
import { legacySheet } from '../../formats/import/graphic.ts'
import { legacyPanels } from '../../formats/import/panel.ts'
import { convertSynth, synthRecord } from '../../formats/synth.ts'
import type { AssetKind } from './api.ts'
import { definitions } from './fields.ts'
import {
  animation,
  background,
  Catalog,
  definition,
  graphic,
  model,
  Progress,
  sound,
  type Entry,
} from './catalog.ts'
import { widgets } from './content.ts'
import { layers, type MapSource } from './maps.ts'

type Jag = Map<number, Buffer>
const member = (jag: Jag, name: string) => jag.get(jagHash(name))

function images(c: Catalog, jag: Jag, g: number, names: Map<number, string>) {
  const index = member(jag, 'index.dat')
  check(index, 'Missing sprite index')
  const pieces = new Map<string, ReturnType<typeof legacySheet>>()
  const ids = new Map<number, string>()
  if (g === 6) for (let id = 0; id < 256; id++) ids.set(jagHash(id + '.dat'), String(id))
  if (g === 4) for (const id of framePieces) ids.set(jagHash(id + '.dat'), id)
  if (g === 1) for (const id of [...fontNames, ...titleNames]) ids.set(jagHash(id + '.dat'), id)
  const data = [...jag].filter(([hash, b]) => b !== index && hash !== jagHash('title.dat') && b.length >= 2)
  data.sort((a, b) => a[1].readUInt16BE() - b[1].readUInt16BE())
  for (const [i, [hash, b]] of data.entries()) {
    const end = data[i + 1]?.[1].readUInt16BE() ?? index.length
    const symbol = ids.get(hash) || names.get(hash) || 'hash_' + hash
    const kind = g === 6 ? 'texture' : g !== 1 ? 'sprite' : fontNames.includes(symbol) ? 'font' : 'title'
    const id = kind === 'font' ? symbol.replace(/_full$/, '') : symbol
    const info: Entry = {
      kind,
      id,
      title: kind === 'texture' ? undefined : symbol,
      size: b.length,
      file: '0/' + g + '/' + hash,
    }
    if (g === 4 && framePieces.includes(id)) {
      try {
        pieces.set(id, legacySheet(b, index, end))
      } catch (e) {
        c.add({ ...info, error: problem(e), unreadable: true })
      }
    } else c.attempt(info, () => graphic(kind, () => legacySheet(b, index, end)))
  }
  if (pieces.size)
    c.attempt({ kind: 'sprite', id: 'back', title: 'back', file: '0/4' }, () =>
      graphic('sprite', () => gameFrame(pieces)),
    )
}

function sounds(c: Catalog, b: Buffer) {
  function rows(filters: boolean) {
    const r = new Reader(b)
    const list = []
    for (let n = r.u16(); n !== 65535; n = r.u16()) {
      const { size } = synthRecord(b.subarray(r.pos), filters, false)
      list.push({ id: String(n), bytes: r.bytes(size) })
    }
    r.end()
    return list
  }
  let records,
    old = false
  try {
    records = rows(true)
  } catch {
    records = rows(false)
    old = true
  }
  for (const { id, bytes } of records)
    c.attempt({ kind: 'synth', id, file: '0/8/' + id, size: bytes.length }, () =>
      sound('synth', old ? Buffer.from(convertSynth(bytes, true)) : bytes),
    )
}

async function configurations(c: Catalog, jag: Jag, p: Progress) {
  for (const kind of definitions) {
    const data = member(jag, kind + '.dat'),
      idx = member(jag, kind + '.idx')
    if (!data) continue
    try {
      check(idx, 'Missing ' + kind + '.idx')
      const r = new Reader(data),
        lengths = new Reader(idx),
        count = r.u16()
      check(count === lengths.u16() && idx.length === 2 + count * 2, 'Invalid config directory')
      for (let n = 0; n < count; n++) {
        if (!(n % 256)) await p.tick('Reading legacy ' + kind, n, count)
        const bytes = r.bytes(lengths.u16())
        c.attempt({ kind, id: String(n), file: '0/2/' + kind + '/' + n, size: bytes.length }, () => {
          const { fields, parts, symbol } = config(kind, bytes, 'legacy')
          return { ...definition(kind, fields, parts), symbol }
        })
      }
      r.end()
    } catch (e) {
      c.add({ kind: 'other', id: kind + '.dat', unreadable: true, error: problem(e) })
    }
  }
}

export async function legacyCatalog(disk: DiskCache, names: Map<number, string>, progress: Progress) {
  const c = new Catalog('legacy')
  const version = new Map<number, Buffer>()
  const maps = new Map<string, MapSource>(),
    parts = new Map<number, { data: MapSource; part: 'm' | 'l' }>()
  if (disk.info.archives.includes(0)) {
    const idx = disk.index(0)
    for (const { id } of disk.groups(0, idx)) {
      await progress.tick('Reading JAG archives', id)
      try {
        const files = jagFiles(disk.raw(0, id, idx))
        const jag = new Map(files.map((f) => [f.hash, f.data]))
        check(files.length === jag.size, 'Duplicate JAG name hash')
        if (id === 2) await configurations(c, jag, progress)
        else if ([1, 4, 6].includes(id)) {
          const photo = id === 1 ? member(jag, 'title.dat') : undefined
          if (photo) await background(c, photo, '0/1/title.dat')
          images(c, jag, id, names)
        } else if (id === 3) {
          const data = member(jag, 'data')
          check(data, 'Missing interface data')
          for (const [id, p] of legacyPanels(data))
            c.add({ kind: 'interface', id: String(id), file: '0/3/' + id, ...widgets(p.components, p.error) })
        } else if (id === 5) {
          for (const [hash, b] of jag) version.set(hash, b)
          const index = member(jag, 'map_index')
          if (index) {
            const r = new Reader(index)
            while (r.pos < index.length) {
              const name = 'm' + r.u8() + '_' + r.u8()
              const data: MapSource = {}
              check(!maps.has(name), 'Duplicate map region')
              maps.set(name, data)
              data.groups = []
              for (const part of ['m', 'l'] as const) {
                const group = r.u16()
                parts.set(group, { data, part })
                data.groups.push('4/' + group)
              }
              r.u8()
            }
          }
        } else if (id === 8) {
          const data = member(jag, 'sounds.dat')
          check(data, 'Missing sound records')
          sounds(c, data)
        } else
          c.add({
            kind: 'other',
            id: '0/' + id,
            error: 'No editable layout for this archive',
            stats: { Files: String(jag.size) },
          })
      } catch (e) {
        progress.signal.throwIfAborted()
        c.add({ kind: 'other', id: '0/' + id, error: problem(e), unreadable: true })
      }
    }
  }
  const midi = member(version, 'midi_index')
  let total = 0
  for (const a of [1, 2, 3, 4]) {
    if (!disk.info.archives.includes(a)) continue
    const index = disk.index(a)
    const table = member(version, ['', 'model', 'anim', 'midi', 'map'][a] + '_crc')
    const groups = disk.groups(a, index)
    for (const [i, { id, size }] of groups.entries()) {
      await progress.tick('Reading legacy archive ' + a, i, groups.length)
      const kind: AssetKind =
        a === 1 ? 'model' : a === 2 ? 'animset' : a === 3 ? (midi?.[id] ? 'jingle' : 'song') : 'map'
      const target = a === 4 ? parts.get(id) : undefined
      const info = { kind, id: String(id), file: a + '/' + id, size }
      try {
        const raw = disk.raw(a, id, index)
        check(raw.length > 2, 'Truncated cache record')
        const data = raw.subarray(0, -2)
        if (table)
          check(
            id * 4 + 4 <= table.length && table.readUInt32BE(id * 4) === crc32(data),
            'Legacy group checksum mismatch',
          )
        const bytes = gunzipSync(data, { maxOutputLength: 16 * 1024 ** 2 })
        total += bytes.length
        if (a === 4) {
          check(target, 'Missing map index entry')
          target.data[target.part] = bytes
        } else
          c.attempt({ ...info, size: bytes.length }, () =>
            a === 1 ? model(bytes) : a === 2 ? animation(bytes) : sound(kind, bytes),
          )
      } catch (e) {
        if (target) target.data.warning = problem(e)
        else c.add({ ...info, unreadable: true, error: problem(e) })
      }
      check(total <= 768 * 1024 ** 2, 'Decoded legacy archive is too large.')
    }
  }
  let count = 0
  for (const [id, data] of maps) {
    await progress.tick('Reading legacy maps', ++count, maps.size)
    c.attempt({ kind: 'map', id, file: '4/' + id, groups: data.groups }, () => layers(id, data, c.profile))
  }
  check(c.items.size, 'No readable indexes found.')
  return c
}
