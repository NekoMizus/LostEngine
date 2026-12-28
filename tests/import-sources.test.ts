import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { crc32, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { jsHash } from '../packages/cache/checks.ts'
import { DiskCache } from '../packages/cache/disk.ts'
import { readIndex } from '../packages/cache/container.ts'
import { readKeys } from '../packages/cache/keys.ts'
import { AssetLibrary } from '../packages/core/import/library.ts'
import { Progress } from '../packages/core/import/catalog.ts'
import { Dictionary } from '../packages/core/import/dictionary.ts'
import { layers, mergeLayers } from '../packages/core/import/maps.ts'
import { detail } from '../packages/core/import/view.ts'
import { encodeMesh, parseObj } from '../packages/formats/mesh.ts'
import { readMap } from '../packages/formats/map.ts'
import { fontCells } from '../packages/formats/import/title.ts'
import { sheet, textureSource } from '../packages/formats/import/graphic.ts'
import { js5Frame, skeleton } from '../packages/formats/import/animation.ts'
import { inspectModel, ob2, remapModel } from '../packages/formats/import/model.ts'
import { config } from '../packages/formats/import/config.ts'
import { unpackTrack } from '../packages/formats/import/track.ts'
import { pyramid, silentMidi } from './art-fixtures.ts'
import { sampleCache } from './cache-fixture.ts'

let tmp: string, library: AssetLibrary
const progress = new Progress()
const filename = (rel: string) => path.join(tmp, rel)

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'revision-inputs-')))
  library = new AssetLibrary(tmp, tmp, path.resolve('packages/cache'))
})
afterEach(() => {
  library.shutdown()
  fs.rmSync(tmp, { recursive: true, force: true })
})

// Minimal single-disk ZIP with stored members, including their checksums.
function zip(members: [string, Buffer][], bad = false) {
  const data: Buffer[] = [],
    directory: Buffer[] = []
  let offset = 0
  for (const [name, bytes] of members) {
    const title = Buffer.from(name)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE((crc32(bytes) ^ Number(bad)) >>> 0, 14)
    header.writeUInt32LE(bytes.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(title.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    header.copy(entry, 6, 4)
    entry.writeUInt32LE(offset, 42)
    directory.push(entry, title)
    data.push(header, title, bytes)
    offset += header.length + title.length + bytes.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(members.length, 8)
  end.writeUInt16LE(members.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  const file = filename('source.zip')
  fs.writeFileSync(file, Buffer.concat([...data, central, end]))
  return file
}

it('browses JS5 inside a ZIP offline, isolates damaged records and remembers names scoped to a layout', async () => {
  const root = filename('disk')
  sampleCache(root)
  const members = fs
    .readdirSync(root)
    .map((name): [string, Buffer] => ['cache/' + name, fs.readFileSync(path.join(root, name))])
  const file = zip([...members, ['ignore.txt', Buffer.from('ignored')]])
  const bytes = fs.readFileSync(file)
  const { id, profile } = await library.open('zip', 'browse', file, undefined, progress)
  expect(profile).toBe('unknown')
  await expect(library.scan(id, profile, progress)).rejects.toThrow(/layout/)
  fs.writeFileSync(filename('obj.pack'), '0=weight_set\n')
  expect(library.install(id, filename('obj.pack'), '500')).toBe(1)
  await library.scan(id, '500', progress)
  const s = library.selection(id)
  expect(s.page({ query: 'weight_set' }, 0).rows[0].key).toBe('obj:0')
  expect(s.page({ query: '19/0' }, 0).total).toBe(4)
  expect(s.page({ query: '19/0/3' }, 0).rows.map((row) => row.key)).toEqual(['obj:3'])
  expect(s.page({ query: '9/0' }, 0).total).toBe(0)
  const d = await detail(s, 'obj:0')
  expect(d.incoming.fields).toMatchObject({ name: 'Brass weights', cost: '123' })
  expect(d.dependencies[0]).toMatchObject({ key: 'model:4', status: 'unreadable' })
  expect(s.describe('obj:1').status).toBe('incompatible')
  expect(s.page({ query: 'checksum' }, 0).rows[0].status).toBe('unreadable')
  expect(() => library.choose(id, { key: 'obj:0', choice: { action: 'add' } })).toThrow(/project/)
  await expect(library.review(id, progress)).rejects.toThrow(/Read-only/)
  library.identify(id, 'obj:0', 'scale')
  expect(s.page({ query: 'scale', confidence: 'Confirmed' }, 0).rows[0].name).toBe('scale')
  library.shutdown()
  expect(fs.readdirSync(tmp).some((n) => n.startsWith('library-'))).toBe(false)
  expect(fs.readFileSync(file)).toEqual(bytes)
  const next = await library.open('folder', 'browse', root, undefined, progress)
  await library.scan(next.id, '500', progress)
  expect(library.selection(next.id).describe('obj:0').name).toBe('scale')
  library.identify(next.id, 'obj:0', '')
  expect(library.selection(next.id).describe('obj:0').name).toBe('Brass weights')
})

it('rejects multiple cache roots, damaged ZIP members and path traversal and removes temporary outputs', async () => {
  const member: [string, Buffer] = ['cache/main_file_cache.dat2', Buffer.of(1)]
  for (const file of [
    () => zip([member, member]),
    () => zip([member, ['other/main_file_cache.idx0', Buffer.of(0)]]),
    () => zip([member], true),
    () => zip([member, ['../outside', Buffer.of(0)]]),
  ]) {
    await expect(library.open('zip', 'browse', file(), undefined, progress)).rejects.toThrow()
    expect(fs.readdirSync(tmp)).toEqual(['source.zip'])
  }
})

const u16 = (n: number) => Buffer.of(n >> 8, n)
const i32 = (n: number) => Buffer.of(n >> 24, n >> 16, n >> 8, n)

it('retains group and file name hashes and reads extended JS5 sector headers', () => {
  const id = 70001
  const table = Buffer.concat([
    Buffer.of(7),
    i32(4),
    Buffer.of(1),
    u16(1),
    i32(id | 0x80000000),
    i32(-7),
    i32(25),
    i32(3),
    u16(2),
    u16(0),
    u16(99),
    i32(123),
    i32(-321),
  ])
  expect(readIndex(table).get(id)).toEqual({
    name: -7,
    crc: 25,
    version: 3,
    files: [0, 99],
    names: [123, -321],
  })
  const idx = Buffer.alloc(6 * (id + 1))
  idx.writeUIntBE(512, id * 6, 3)
  idx.writeUIntBE(1, id * 6 + 3, 3)
  const disk = Buffer.alloc(520 * 3)
  for (const n of [0, 1]) {
    const p = (n + 1) * 520
    disk.writeUInt32BE(id, p)
    disk.writeUInt16BE(n, p + 4)
    disk.writeUIntBE(n ? 0 : 2, p + 6, 3)
    disk[p + 9] = 7
    disk.fill(31 + n, p + 10, p + 520)
  }
  fs.writeFileSync(filename('main_file_cache.dat2'), disk)
  fs.writeFileSync(filename('main_file_cache.idx7'), idx)
  const cache = new DiskCache(tmp)
  expect(cache.raw(7, id)).toEqual(Buffer.concat([Buffer.alloc(510, 31), Buffer.of(32, 32)]))
  disk[1049] = 8
  fs.writeFileSync(cache.data, disk)
  expect(() => cache.raw(7, id)).toThrow(/sector/)
})

it('converts a legacy gzip model from an idx/dat cache to an editable model', async () => {
  const model = Buffer.from(encodeMesh(parseObj(pyramid)))
  const raw = Buffer.concat([gzipSync(model), Buffer.of(0, 1)])
  const disk = Buffer.alloc(1040)
  disk[527] = 2
  raw.copy(disk, 528)
  const root = filename('Content')
  for (const dir of ['pack', 'models']) fs.mkdirSync(path.join(root, dir), { recursive: true })
  fs.writeFileSync(path.join(root, 'pack/model.pack'), '')
  const cache = filename('cache')
  fs.mkdirSync(cache)
  fs.writeFileSync(path.join(cache, 'main_file_cache.dat'), disk)
  fs.writeFileSync(path.join(cache, 'main_file_cache.idx1'), Buffer.of(0, 0, raw.length, 0, 0, 1))
  const project = { root, revision: 289 }
  const { id, format } = await library.open('folder', 'import', cache, project, progress)
  expect(format).toBe('Legacy')
  await library.scan(id, 289, progress)
  const view = await detail(library.selection(id), 'model:0')
  expect(view.incoming.mesh?.variants[0].parts).toEqual(['part0'])
  library.choose(id, { key: 'model:0', choice: { action: 'add', symbol: 'tower' } })
  const batch = await library.review(id, progress)
  await library.apply(batch.id, project, filename('history.sqlite'), progress)
  expect(fs.readFileSync(path.join(root, 'models/tower.ob2'))).toEqual(model)
  expect(fs.readFileSync(path.join(cache, 'main_file_cache.dat'))).toEqual(disk)
})

it('checks the bundled name hashes and reads both tables with CRLF line endings', () => {
  const rows = (name: string) => {
    const text = fs.readFileSync('packages/cache/names/' + name, 'utf8')
    fs.writeFileSync(filename(name), text.replace(/\r?\n/g, '\r\n'))
    return text
      .trimEnd()
      .split(/\r?\n/)
      .map((line) => line.split('\t'))
  }
  const js = rows('js5.tsv'),
    models = rows('377.tsv')
  expect(js.filter(([, , hash, name]) => jsHash(name) !== Number(hash))).toEqual([])
  expect(models.filter(([, , digest]) => !/^[a-f0-9]{64}$/.test(digest))).toEqual([])
  const db = new Dictionary(':memory:', tmp)
  try {
    const [, name, digest] = models[0]
    expect(db.aliases('468', { kind: 'model', id: '99', digest })[0].name).toBe(name)
    expect(
      db.aliases('468', { kind: 'song', id: '10', archive: 6, groupHash: jsHash('scape main') })[0].source,
    ).toBe('RuneStar')
  } finally {
    db.close()
  }
})

it('distinguishes exact model evidence, name hash collisions, gamevals and per-revision suggestions', () => {
  const db = new Dictionary(':memory:', path.resolve('packages/cache/names'))
  try {
    const [id, name, digest] = fs
      .readFileSync('packages/cache/names/377.tsv', 'utf8')
      .split(/\r?\n/)[0]
      .split('\t')
    expect(db.aliases('468', { kind: 'model', id })).toEqual([])
    expect(db.aliases('468', { kind: 'model', id: '900', digest })[0]).toMatchObject({
      name,
      confidence: 'Exact',
    })
    const song = { kind: 'song' as const, id: '10', archive: 6, groupHash: jsHash('scape main') }
    expect(db.aliases('468', song)[0]).toMatchObject({
      name: 'scape main',
      source: 'RuneStar',
      confidence: 'High',
    })
    fs.writeFileSync(
      filename('list.tsv'),
      '6\t10\t-1\t' + song.groupHash + '\tother title\n468\tmodel\t64\tarm\n',
    )
    db.install(filename('list.tsv'), '468')
    expect(db.aliases('468', song).map((a) => a.confidence)).toEqual(['Suggested', 'Suggested'])
    expect(db.aliases('468', { kind: 'model', id: '64' })[0].name).toBe('arm')
    expect(db.aliases('500', { kind: 'model', id: '64' })).toEqual([])
    fs.writeFileSync(filename('NpcID.java'), 'public static final int WALKER = 8;\n')
    db.install(filename('NpcID.java'), 'os217')
    expect(db.aliases('os217', { kind: 'npc', id: '8' })[0]).toMatchObject({
      name: 'walker',
      confidence: 'Suggested',
    })
    expect(db.aliases('468', { kind: 'npc', id: '8' })).toEqual([])
    fs.writeFileSync(filename('bad.tsv'), '468\tmodel\t100\tone\ninvalid')
    expect(() => db.install(filename('bad.tsv'), '468')).toThrow()
    expect(db.aliases('468', { kind: 'model', id: '100' })).toEqual([])
  } finally {
    db.close()
  }
})

it('decodes terrain and scenery independently and maps the floor and scenery namespaces', () => {
  const m = Buffer.concat([Buffer.of(82, 2, 1, 1, 6), Buffer.alloc(16383)])
  const l = Buffer.of(3, 1, 41, 0, 0)
  const source = layers('m1_2', { m, l }, '468').map!
  const values = new Map([
    ['flo:u0', 7],
    ['flo:o0', 5],
    ['loc:2', 9],
  ])
  expect(new Set(source.links.map((l) => l.key))).toEqual(new Set(values.keys()))
  const result = readMap(mergeLayers(source, undefined, new Set(['MAP', 'LOC']), (k) => values.get(k)!))
  expect(result.land.get(0)).toMatchObject({ u: 8, o: 6, h: 6 })
  expect(result.locs[0]).toMatchObject({ id: 9, angle: 1, shape: 10 })
  const partial = layers('m1_2', { m, l: Buffer.of(1) }, '468')
  expect(partial.warning).toMatch(/Scenery unavailable/)
  expect(partial.map?.summary.LOC).toBeUndefined()
  const wide = layers('m1_2', { m: Buffer.alloc(32768), l: Buffer.of(0) }, 'os217')
  expect(wide.map?.summary.MAP).toContain('0 tiles')
  const extension = Buffer.concat([m, Buffer.of(2, 32, 8, 32)])
  const hd = layers('m1_2', { m: extension, l }, '681')
  expect(hd.map?.summary).toEqual(source.summary)
  expect(hd.warning).toMatch(/environment/)
  expect(layers('m1_2', { m: extension, l }, '468').map?.summary.MAP).toBeUndefined()
  expect(layers('m1_2', { m: Buffer.concat([m, Buffer.of(128)]), l }, '681').map?.summary.MAP).toBeUndefined()
})

it('accepts only well-formed group key lists and does not bind keys across archives', () => {
  const path = filename('keys.json')
  const row = { archive: 5, group: 3, name_hash: 40, key: [1, 2, 3, 4] }
  fs.writeFileSync(path, JSON.stringify([row, { archive: 5, group: 6, key: [0, 0, 0, 0] }]))
  const keys = readKeys(path)
  expect(keys.get('5/3/40')).toEqual(row.key)
  expect(keys.size).toBe(1)
  for (const data of [[row, row], [{ ...row, key: [1] }], { wrong: true }]) {
    fs.writeFileSync(path, JSON.stringify(data))
    expect(() => readKeys(path)).toThrow()
  }
})

it('decodes playable sequences, untouched MIDI timing, and palette images without accepting unsupported layouts', () => {
  expect(config('spotanim', Buffer.of(1, 0, 22, 7, 200, 8, 144, 0), '468').fields).toEqual({
    model: '22',
    ambient: '-56',
    contrast: '-112',
  })
  const seq = config('seq', Buffer.of(1, 0, 1, 0, 4, 0, 1, 0, 2, 0), 'os217')
  expect(seq.fields).toEqual({ frame1: '131073', delay1: '4' })
  expect(() => config('npc', Buffer.of(2, 97, 0, 254, 0), '468')).toThrow(/opcode/)
  expect(unpackTrack(Buffer.of(7, 96, 1, 0, 96))).toEqual(Buffer.from(silentMidi()))
  const data = Buffer.of(0, 1, 0x55, 0x88, 0x77, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1)
  expect(sheet(data).data).toEqual(Buffer.of(0x55, 0x88, 0x77, 255))
  expect(() => sheet(data.subarray(0, -1))).toThrow()
  expect(textureSource(Buffer.of(0, 0, 0, 1, 0, 123, 0, 0, 0, 0, 0, 0))).toBe(123)
  expect(() => textureSource(Buffer.of(0, 0, 0, 2))).toThrow(/Layered/)
})

it('converts compact and textured JS5 models while retaining geometry and remapping materials', () => {
  const model = Buffer.from(encodeMesh(parseObj(pyramid)))
  const h = model.subarray(-18),
    body = model.subarray(0, -18)
  const compact = Buffer.concat([
    body,
    h.subarray(0, 10),
    Buffer.of(0),
    h.subarray(10),
    u16(0),
    Buffer.of(255, 254),
  ])
  expect(ob2(compact, 'os217')).toEqual({ bytes: model, error: undefined })
  const faces = h.readUInt16BE(2)
  const materials = Buffer.alloc(2 * faces)
  materials.writeUInt16BE(13)
  const split = h.readUInt16BE() + faces + h.readUInt16BE(16)
  const modern = Buffer.concat([
    body.subarray(0, split),
    materials,
    body.subarray(split),
    h.subarray(0, 9),
    Buffer.of(1),
    h.subarray(9),
    u16(0),
    Buffer.of(255, 255),
  ])
  const { bytes, error } = ob2(modern, 'os217')
  expect(error).toBeUndefined()
  const converted = inspectModel(bytes)
  expect(converted.geometry).toBe(inspectModel(model).geometry)
  expect(converted.materials).toEqual([12])
  expect(inspectModel(remapModel(bytes, converted.offsets, (id) => id + 1)).materials).toEqual([13])
  expect(inspectModel(bytes).materials).toEqual([12])
  const weighted = Buffer.from(compact)
  weighted[weighted.length - 13] = 1
  expect(ob2(weighted, 'os217').error).toMatch(/preview only/)
})

it('keeps HD floors, frame units and traditional sequences separate from source-only settings', () => {
  const floor = config('underlay', Buffer.of(1, 40, 40, 32, 2, 2, 2, 3, 1, 0, 0), '681')
  expect(floor.fields).toEqual({ colour: '0x282820', texture: '514' })
  expect(floor.metadata).toEqual({ materialScale: '256' })
  const overlay = config('overlay', Buffer.of(3, 255, 255, 1, 4, 5, 6, 7, 1, 2, 3, 11, 5, 12, 0), '681')
  expect(overlay.fields).toEqual({ colour: '0x040506', overlay: 'yes' })
  expect(overlay.metadata?.mapColour).toBe('0x010203')
  const base = skeleton(Buffer.of(2, 1, 2, 0, 1, 255, 255, 255, 255, 1, 1, 0, 1), '681')
  const frames = new Map([[1, base]])
  expect(js5Frame(Buffer.of(1, 0, 1, 2, 1, 1, 68, 80), frames, 70000, '681').values).toEqual(
    Buffer.of(65, 65),
  )
  expect(() => js5Frame(Buffer.of(1, 0, 1, 2, 1, 1, 68, 81), frames, 70000, '681')).toThrow(/precision/)
  const seq = config('seq', Buffer.of(15, 1, 0, 1, 0, 3, 0, 7, 0, 1, 13, 0, 1, 1, 0, 1, 1, 0), '681')
  expect(seq.fields).toEqual({ delay1: '3', frame1: '65543' })
  expect(seq.metadata).toEqual({ 'sequence flag 15': 'yes', frameSounds: '1=257' })
  expect(() => config('seq', Buffer.of(1, 0, 1, 0, 3, 0, 7, 0, 1, 13, 0, 1, 1, 0), '681')).toThrow()
})

it('pads JS5 glyph cells without moving pixels or confusing character layouts', () => {
  const data = Buffer.alloc(256 * 2 * 3 * 4)
  data.writeUInt32BE(0xffffffff, (65 * 6 + 3) * 4)
  const source = { width: 2, height: 3, count: 256, reason: '', data }
  const padded = fontCells(source)
  expect(padded.width).toBe(20)
  expect(padded.data.readUInt32BE((65 * 400 + 21) * 4)).toBe(0xffffffff)
  expect(padded.data.readUInt32BE((65 * 400 + 22) * 4)).toBe(0)
  expect(fontCells({ ...source, count: 128 }).width).toBe(2)
})
