import { it, expect } from 'vitest'
import { crc32, gzipSync } from 'node:zlib'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DiskCache } from '../packages/cache/disk.ts'
import { cacheDefinition } from '../packages/cache/definitions.ts'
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
  expect(() => readIndex(Buffer.of(7))).toThrow(/protocol/)
})
