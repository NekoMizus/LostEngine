import { scanCache } from '../packages/cache/scan.ts'
import { sampleCache } from './cache-fixture.ts'
import { it, expect } from 'vitest'
import { crc32, gzipSync } from 'node:zlib'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DiskCache } from '../packages/cache/disk.ts'
import { cacheDefinition, definitionLayout } from '../packages/cache/definitions.ts'
import { readIndex, splitGroup, unpackJs5 } from '../packages/cache/container.ts'
const i32 = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0)
  return b
}
const raw = (b: Buffer) => Buffer.concat([Buffer.of(0), i32(b.length), b])
it('splits interleaved JS5 groups with signed length differences', () => {
  const data = Buffer.concat([Buffer.from('abcd12345'), i32(3), i32(-2), i32(2), i32(1), Buffer.of(2)])
  expect(splitGroup(data, [5, 9]).map((f) => f.toString())).toEqual(['abc12', 'd345'])
  expect(() => splitGroup(data.subarray(2), [5, 9])).toThrow()
})
it('inspects a local JS5 500 item through the disk, reference index and compressed group', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lostengine-js5-'))
  try {
    const body = Buffer.concat([
      Buffer.of(1, 0, 4, 2),
      Buffer.from('Test item'),
      Buffer.of(0, 11, 12),
      i32(125),
      Buffer.of(0),
    ])
    const payload = gzipSync(body)
    const bytes = Buffer.concat([Buffer.of(2), i32(payload.length), i32(body.length), payload])
    const metadata = Buffer.concat([
      Buffer.of(6),
      i32(1),
      Buffer.of(0, 0, 1, 0, 2),
      i32(crc32(bytes)),
      i32(42),
      Buffer.of(0, 1, 0, 7),
    ])
    const disk = Buffer.alloc(520 * 3)
    function write(a: number, g: number, sector: number, data: Buffer) {
      const idx = Buffer.alloc((g + 1) * 6)
      idx.writeUIntBE(data.length, g * 6, 3)
      idx.writeUIntBE(sector, g * 6 + 3, 3)
      fs.writeFileSync(path.join(root, 'main_file_cache.idx' + a), idx)
      disk.writeUInt16BE(g, sector * 520)
      disk[sector * 520 + 7] = a
      data.copy(disk, sector * 520 + 8)
    }
    write(255, 19, 1, raw(metadata))
    write(19, 2, 2, Buffer.concat([bytes, Buffer.of(0, 42)]))
    const file = path.join(root, 'main_file_cache.dat2')
    fs.writeFileSync(file, disk)
    const cache = new DiskCache(root)
    expect(cache.groups(19)).toEqual([{ id: 2, size: bytes.length + 2 }])
    expect(cache.inspect(19, 2)[0].definition).toMatchObject({
      name: 'Test item',
      id: 519,
      fields: { model: '4', stackable: 'yes', cost: '125' },
    })
    expect(fs.readFileSync(file)).toEqual(disk)
    disk[1055] ^= 1
    fs.writeFileSync(file, disk)
    expect(() => cache.inspect(19, 2)).toThrow(/checksum/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
it('reads loc data and refuses unsupported cache opcodes and protocols', () => {
  expect(cacheDefinition('loc', 101, Buffer.of(17, 0)).fields).toEqual({ noWalkOrRangeBlock: 'yes' })
  expect(cacheDefinition('loc', 101, Buffer.of(1, 1, 0, 123, 10, 14, 2, 15, 3, 0)).fields).toEqual({
    width: '2',
    length: '3',
    models: '123, 10',
  })
  expect(() => cacheDefinition('obj', 12, Buffer.of(255, 0))).toThrow(/opcode/)
  expect(() => unpackJs5(Buffer.of(0, 0, 1, 0, 1))).toThrow()
  expect(() => readIndex(Buffer.of(8))).toThrow(/protocol/)
})

it('counts mixed files independently, preserves known fields and separates container problems', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-'))
  try {
    sampleCache(root)
    const snapshot = () => fs.readdirSync(root).map((name) => crc32(fs.readFileSync(path.join(root, name))))
    const before = snapshot()
    const cache = new DiskCache(root)
    const report = await scanCache(cache, [19, 18, 19])
    expect(report.cancelled).toBe(false)
    expect(report.archives).toHaveLength(2)
    expect(report.archives[0]).toMatchObject({
      archive: 19,
      decoded: 2,
      unsupported: 1,
      damaged: 1,
      groups: 4,
      total: 4,
      unsupportedContainers: 1,
      damagedContainers: 2,
    })
    const issues = report.archives[0].issues
    expect(issues).toHaveLength(5)
    expect(issues[0]).toMatchObject({
      archive: 19,
      group: 0,
      file: 1,
      opcode: 254,
      offset: 52,
      previewOffset: 44,
      status: 'unsupported',
    })
    expect(issues[0].preview).toHaveLength(64)
    expect(issues[0].preview.slice(16, 18)).toBe('fe')
    expect(issues[1]).toMatchObject({
      archive: 19,
      group: 0,
      file: 2,
      opcode: 1,
      offset: 0,
      status: 'damaged',
    })
    expect(issues[2]).toMatchObject({ archive: 19, group: 1, status: 'unsupported' })
    expect(issues[3].error).toMatch(/checksum/)
    expect(issues[4].error).toMatch(/length/)
    const files = cache.inspect(19, 0)
    expect(files[1].definition).toBeUndefined()
    expect(files[1].partial).toMatchObject({
      name: 'Brass weights',
      fields: { stackable: 'yes', members: 'yes' },
    })
    expect(files[3].definition?.fields.cost).toBe('123')
    expect(report.archives[1]).toMatchObject({ archive: 18, decoded: 1, issues: [] })
    expect(cache.inspect(18, 0)[0].definition).toMatchObject({
      kind: 'npc',
      fields: { models: '1 / 2', combatLevel: '50' },
    })
    expect((await scanCache(cache, [18], 'os217')).archives[0]).toMatchObject({ unsupported: 1, decoded: 0 })
    await expect(scanCache(cache, [255])).rejects.toThrow(/archives/)
    await expect(scanCache(cache, [])).rejects.toThrow(/archives/)
    expect(snapshot()).toEqual(before)
    const disk = path.join(root, 'main_file_cache.dat2')
    const bytes = fs.readFileSync(disk)
    bytes[520 + 8 + 5] = 9
    fs.writeFileSync(disk, bytes)
    const [row] = (await scanCache(cache, [19])).archives
    expect(row).toMatchObject({ unsupportedContainers: 1, damagedContainers: 0, decoded: 0, groups: 0 })
    expect(row.issues[0].error).toMatch(/protocol 9/)
    expect(row.issues[0].file).toBeUndefined()
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('cancels between archives and bounds repeated diagnostics', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-'))
  try {
    sampleCache(root, true)
    const cache = new DiskCache(root)
    const controller = new AbortController()
    const report = await scanCache(cache, [18, 16, 19], '500', controller.signal, (p) => {
      if (p.archive === 16 && p.unsupported) controller.abort()
    })
    expect(report.cancelled).toBe(true)
    expect(report.archives).toHaveLength(2)
    expect(report.archives[0].decoded).toBe(1)
    expect(report.archives[1].issues.length).toBeLessThanOrEqual(32)
    expect(report.archives[1].unsupported).toBeGreaterThan(0)
    expect(report.archives[1].groups).toBeLessThan(2500)
    expect(await scanCache(cache, [18], '500', controller.signal)).toEqual({ archives: [], cancelled: true })
    expect((await scanCache(cache, [19])).archives[0].decoded).toBe(2)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('rejects incomplete definitions, extra bytes, malformed lengths, duplicate IDs and invalid flags', () => {
  expect(() => cacheDefinition('loc', 3, Buffer.of(2, 97))).toThrow(/string.*opcode 2 at byte 0/)
  expect(() => cacheDefinition('obj', 1, Buffer.of(11))).toThrow(/Unterminated.*byte 1/)
  expect(() => cacheDefinition('obj', 1, Buffer.of(11, 0, 0))).toThrow(/terminator.*byte 2/)
  expect(() => cacheDefinition('obj', 1, Buffer.of(249, 1, 2, 0, 1, 2, 0))).toThrow(/parameter type/)
  expect(() => unpackJs5(Buffer.of(2, 0, 0, 0, 1, 2, 0, 0, 1, 0))).toThrow(/length/)
  expect(() => readIndex(Buffer.of(5, 16))).toThrow(/flags/)
  expect(() => readIndex(Buffer.of(5, 0, 0, 2, 0, 1, 0, 0))).toThrow(/delta/)
  expect(() => readIndex(Buffer.of(7, 0, 0, 0, 1, 0, 255, 255, 255, 255))).toThrow(/extended/)
  expect(() => splitGroup(Buffer.of(0, 0, 0, 0), [1, 2])).toThrow(/table/)
})
it('reads protocol 7 extended file IDs and applies only the selected configuration layout', () => {
  const ref = Buffer.concat([
    Buffer.of(7),
    i32(2),
    Buffer.of(0, 0, 1, 0, 6),
    i32(21),
    i32(2),
    Buffer.of(0, 1),
    i32(0x80010001),
  ])
  expect(readIndex(ref).get(6)?.files).toEqual([65537])
  expect(cacheDefinition('loc', 2, Buffer.of(1, 1, 10, 1, 128, 0, 159, 99, 0), '681').fields.models).toBe(
    'Shape 10 → 40803',
  )
  expect(cacheDefinition('obj', 2, Buffer.of(75, 255, 254, 13, 3, 0), 'os217').fields).toEqual({
    weightGrams: '-2',
    wearSlot: '3',
  })
  expect(() => cacheDefinition('obj', 2, Buffer.of(75, 255, 254, 0), '500')).toThrow(/opcode 75/)
  expect(cacheDefinition('varbit', 10, Buffer.of(1, 0, 84, 1, 3, 0), '468').fields).toEqual({
    baseVar: '84',
    startBit: '1',
    endBit: '3',
  })
  expect(() => cacheDefinition('varbit', 10, Buffer.of(1, 0, 84, 1, 32, 0), '468')).toThrow(/bit range/)
})

it('uses revision 500 config groups and split archive widths from Client d19982a', () => {
  for (const [archive, kind, width] of [
    [16, 'loc', 256],
    [17, 'enum', 256],
    [18, 'npc', 128],
    [19, 'obj', 256],
    [20, 'seq', 128],
    [21, 'spot', 256],
    [22, 'varbit', 1024],
  ] as const) {
    expect(definitionLayout('500', archive, 3)).toEqual({ kind, base: width * 3 })
  }
  expect(definitionLayout('500', 2, 6)).toBeUndefined()
  expect(definitionLayout('468', 2, 6)).toEqual({ kind: 'loc', base: 0 })
  expect(definitionLayout('500', 2, 11)).toEqual({ kind: 'param', base: 0 })
  expect(cacheDefinition('param', 1, Buffer.of(1, 115, 5, 65, 0, 0)).fields).toEqual({
    type: '115',
    defaultString: 'A',
  })
  expect(cacheDefinition('enum', 1, Buffer.of(5, 0, 1, 0, 0, 0, 3, 66, 0, 0)).fields).toEqual({
    'value 3': 'B',
  })
  expect(cacheDefinition('overlay', 1, Buffer.of(1, 0, 1, 255, 3, 1, 1, 5, 0)).fields).toEqual({
    colour: '#0001ff',
    material: '257',
    noOcclusion: 'yes',
  })
  expect(cacheDefinition('kit', 1, Buffer.of(1, 5, 2, 1, 0, 9, 61, 0, 4, 0)).fields).toEqual({
    type: '5',
    models: '9',
    head2: '4',
  })
  expect(cacheDefinition('spot', 4, Buffer.of(1, 0, 2, 2, 0, 6, 9, 0)).fields).toEqual({
    model: '2',
    anim: '6',
    hillSkew: 'yes',
  })
  expect(
    cacheDefinition('npc', 1, Buffer.of(102, 0, 12, 107, 118, 0, 1, 0, 2, 0, 3, 1, 0, 4, 0, 5, 0)).fields,
  ).toEqual({ headIcon: '12', inactive: 'yes', morph: '1, 2, 3', variants: '4 / 5' })
  const seq = Buffer.of(
    1,
    0,
    2,
    0,
    4,
    0,
    5,
    0,
    6,
    0,
    7,
    0,
    1,
    0,
    2,
    12,
    1,
    0,
    4,
    0,
    2,
    13,
    0,
    2,
    0,
    2,
    0,
    0,
    10,
    0,
    20,
    0,
  )
  expect(cacheDefinition('seq', 2, seq).fields).toMatchObject({
    delays: '4 / 5',
    frames: '65542, 131079',
    interfaceFrames: '131076',
    sounds: '— / 10, 20',
  })
  expect(() => cacheDefinition('seq', 2, seq.subarray(0, -2))).toThrow(/opcode 13 at byte 21/)
  expect(() => cacheDefinition('seq', 2, Buffer.of(2, 0, 0, 40, 0, 0))).toThrow(/opcode 40/)
})

it('enforces a fixed BZip2 output size even when the declared length is zero', () => {
  const body = Buffer.from('314159265359338bcfac000001018002000c00200021981984185dc914e14240ce2f3eb0', 'hex')
  const empty = Buffer.from('17724538509000000000', 'hex')
  const packed = (data: Buffer, size: number) =>
    Buffer.concat([Buffer.of(1), i32(data.length), i32(size), data])
  expect(unpackJs5(packed(body, 4)).toString()).toBe('test')
  expect(unpackJs5(packed(empty, 0))).toEqual(Buffer.alloc(0))
  expect(() => unpackJs5(packed(body, 0))).toThrow()
  expect(() => unpackJs5(packed(body, 12))).toThrow()
})
