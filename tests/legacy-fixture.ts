import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'

export function versioned(payload: Buffer, version = 0x1234) {
  return Buffer.concat([gzipSync(payload), Buffer.of(version >> 8, version)])
}
export function legacyFixture(parent: string, custom?: Buffer) {
  const small = Buffer.from('test map'),
    large = randomBytes(1920)
  const root = path.join(parent, 'Cache')
  const data = path.join(root, 'main_file_cache.dat')
  const index = path.join(root, 'main_file_cache.idx1')
  fs.mkdirSync(root)
  const blocks = [Buffer.alloc(520)]
  const indices = new Map<number, Buffer>()
  function add(archive: number, group: number, bytes: Buffer) {
    const idx = indices.get(archive) ?? Buffer.alloc(6 * 11)
    indices.set(archive, idx)
    idx.writeUIntBE(bytes.length, group * 6, 3)
    idx.writeUIntBE(blocks.length, group * 6 + 3, 3)
    for (let offset = 0; offset < bytes.length; offset += 512) {
      const block = Buffer.alloc(520)
      block.writeUInt16BE(group, 0)
      block.writeUInt16BE(offset / 512, 2)
      block.writeUIntBE(offset + 512 < bytes.length ? blocks.length + 1 : 0, 4, 3)
      block[7] = archive + 1
      bytes.copy(block, 8, offset, offset + 512)
      blocks.push(block)
    }
  }
  // This JAG entry is opaque to the exporter and must be carried byte-for-byte.
  add(0, 1, Buffer.from('opaque JAG'))
  add(1, 2, custom ?? versioned(small))
  add(1, 5, versioned(large, 17))
  add(4, 9, versioned(small, 1))
  fs.writeFileSync(data, Buffer.concat(blocks).subarray(0, -20))
  for (const [a, idx] of indices) fs.writeFileSync(path.join(root, 'main_file_cache.idx' + a), idx)
  fs.writeFileSync(path.join(root, 'unrelated.txt'), 'private')
  const file = path.join(parent, 'replacement.bin')
  fs.writeFileSync(file, large)
  return { root, data, index, file, small, large, output: path.join(parent, 'Variant') }
}
export function cacheSnapshot(root: string) {
  return Object.fromEntries(
    fs.readdirSync(root).map((file) => [file, fs.readFileSync(path.join(root, file))]),
  )
}
