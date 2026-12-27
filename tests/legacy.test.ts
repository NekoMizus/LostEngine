import { it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomBytes } from 'node:crypto'
import { crc32, gzipSync, gunzipSync } from 'node:zlib'
import { LegacyCopy } from '../packages/cache/copy.ts'
import { DiskCache } from '../packages/cache/disk.ts'
import { cacheSnapshot, legacyFixture, versioned } from './legacy-fixture.ts'

const folders: string[] = []
function sample(bytes?: Buffer) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-copy-'))
  folders.push(parent)
  return { ...legacyFixture(parent, bytes), parent }
}
afterEach(() => {
  vi.restoreAllMocks()
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true })
})
it.each([2, 5])('appends a fresh chain to a partial final sector and only replaces group %i', async (id) => {
  const { root, file, large, small, data, output } = sample()
  const input = cacheSnapshot(root)
  const copy = new LegacyCopy(root)
  const replacement = id === 2 ? large : small
  fs.writeFileSync(file, replacement)
  const before = id === 2 ? small : large
  const review = await copy.preview(1, id, file)
  expect(review).toMatchObject({
    archive: 1,
    group: id,
    version: id === 2 ? 0x1234 : 17,
    groups: 4,
    before: { crc: crc32(before), size: before.length, sectors: id === 2 ? 1 : 4 },
    after: { crc: crc32(replacement), size: replacement.length, sectors: id === 2 ? 4 : 1 },
  })
  const original = new DiskCache(root)
  expect(review.before.gzipCrc).toBe(crc32(original.raw(1, id).subarray(0, -2)))
  expect(cacheSnapshot(root)).toEqual(input)
  const result = await copy.export(review.id, output)
  expect(result.unchanged).toBe(3)
  expect(cacheSnapshot(root)).toEqual(input)
  expect(fs.readdirSync(output).sort()).toEqual(
    Object.keys(input)
      .filter((n) => n.startsWith('main_file_cache.'))
      .sort(),
  )
  const disk = new DiskCache(output)
  const raw = disk.raw(1, id)
  expect(gunzipSync(raw.subarray(0, -2))).toEqual(replacement)
  expect(raw.subarray(-2)).toEqual(original.raw(1, id).subarray(-2))
  expect(raw[9]).toBe(0)
  expect(review.after.gzipCrc).toBe(crc32(raw.subarray(0, -2)))
  expect(disk.inspect(1, id)[0]).toMatchObject({ size: replacement.length, crc: crc32(replacement) })
  const source = fs.readFileSync(data),
    target = fs.readFileSync(disk.data)
  expect(target.subarray(0, source.length)).toEqual(source)
  const first = Math.ceil(source.length / 520)
  expect(disk.index(1).readUIntBE(id * 6 + 3, 3)).toBe(first)
  expect(target.length).toBe((first + review.after.sectors) * 520)
  expect(target.readUIntBE(target.length - 520 + 4, 3)).toBe(0)
  for (const a of original.info.archives) {
    for (const g of original.groups(a)) {
      if (a === 1 && g.id === id) continue
      expect(disk.raw(a, g.id)).toEqual(original.raw(a, g.id))
      expect(disk.index(a).subarray(g.id * 6, g.id * 6 + 6)).toEqual(
        original.index(a).subarray(g.id * 6, g.id * 6 + 6),
      )
    }
  }
  await expect(copy.export(review.id, output + '2')).rejects.toThrow(/Review/)
})
it('rejects the input, descendants, linked destinations, existing folders and stale reviews', async () => {
  const { root, file, parent, data, output, large } = sample()
  const copy = new LegacyCopy(root)
  const input = cacheSnapshot(root)
  const first = await copy.preview(1, 2, file)
  const second = await copy.preview(1, 5, file)
  await expect(copy.export(first.id, output)).rejects.toThrow(/Review/)
  const existing = path.join(parent, 'existing')
  fs.mkdirSync(existing)
  const alias = path.join(parent, 'linked')
  fs.symlinkSync(root, alias)
  for (const bad of [root, path.join(root, 'inside'), path.join(alias, 'inside'), existing, alias]) {
    await expect(copy.export(second.id, bad)).rejects.toThrow(/outside|exists/)
  }
  expect(cacheSnapshot(root)).toEqual(input)
  fs.writeFileSync(file, Buffer.alloc(large.length))
  await expect(copy.export(second.id, output)).rejects.toThrow(/changed/)
  fs.writeFileSync(file, large)
  const bytes = fs.readFileSync(data)
  bytes[15] ^= 1
  fs.writeFileSync(data, bytes)
  await expect(copy.export(second.id, output)).rejects.toThrow(/changed/)
  expect(fs.existsSync(output)).toBe(false)
})
it('refuses JAG, JS5, unsupported indexes, linked inputs and invalid gzip trailers', async () => {
  const { root, file, parent, index } = sample()
  const copy = new LegacyCopy(root)
  await expect(copy.preview(0, 1, file)).rejects.toThrow(/archive/)
  await expect(copy.preview(1, 0, file)).rejects.toThrow(/archive/)
  const link = path.join(parent, 'payload.link')
  fs.symlinkSync(file, link)
  await expect(copy.preview(1, 5, link)).rejects.toThrow(/regular/)
  fs.writeFileSync(path.join(root, 'main_file_cache.dat2'), '')
  expect(() => new LegacyCopy(root)).toThrow(/JS5/)
  const extra = sample()
  fs.writeFileSync(path.join(extra.root, 'main_file_cache.idx5'), '')
  expect(() => new LegacyCopy(extra.root)).toThrow(/legacy/)
  const linked = sample()
  fs.symlinkSync(index, path.join(linked.root, 'main_file_cache.idx2'))
  expect(() => new LegacyCopy(linked.root)).toThrow(/Invalid/)
  const buf = Buffer.from('one file')
  for (const bad of [
    Buffer.alloc(128),
    gzipSync(buf),
    versioned(buf, 0),
    Buffer.concat([gzipSync(Buffer.alloc(0)), Buffer.of(0, 1, 2)]),
    Buffer.concat([gzipSync(buf), Buffer.of(0, 1, 2)]),
  ]) {
    const f = sample(bad)
    await expect(new LegacyCopy(f.root).preview(1, 2, f.file)).rejects.toThrow()
    expect(fs.existsSync(f.output)).toBe(false)
  }
})
it('checks sector references in every archive, including the final pointer and missing entries', async () => {
  for (const fault of ['archive', 'id', 'part', 'loop', 'final', 'empty', 'truncated', 'missing']) {
    const { root, file, index, data } = sample()
    const bytes = fs.readFileSync(data)
    const idx = fs.readFileSync(index)
    const head = idx.readUIntBE(5 * 6 + 3, 3)
    if (fault === 'archive') bytes[head * 520 + 7] = 5
    if (fault === 'id') bytes[head * 520 + 1]++
    if (fault === 'part') bytes[head * 520 + 3]++
    if (fault === 'loop') bytes.writeUIntBE(head, head * 520 + 4, 3)
    if (fault === 'final') bytes.writeUIntBE(1, 520 + 4, 3)
    if (fault === 'empty') idx[5] = 1
    if (fault === 'missing') idx.writeUIntBE(0xffffff, 5 * 6 + 3, 3)
    fs.writeFileSync(data, bytes)
    fs.writeFileSync(index, fault === 'truncated' ? idx.subarray(0, -1) : idx)
    const snapshot = cacheSnapshot(root)
    await expect(async () => new LegacyCopy(root).preview(4, 9, file)).rejects.toThrow(/sector|index/i)
    expect(cacheSnapshot(root)).toEqual(snapshot)
  }
})
it('enforces the payload and compressed size limits before publishing', async () => {
  const { root, file, output } = sample()
  const copy = new LegacyCopy(root)
  fs.truncateSync(file, 32 * 1024 * 1024 + 1)
  await expect(copy.preview(1, 2, file)).rejects.toThrow(/32 MiB/)
  fs.writeFileSync(file, randomBytes(2_000_001))
  await expect(copy.preview(1, 2, file)).rejects.toThrow(/2,000,000/)
  expect(fs.existsSync(output)).toBe(false)
})
it('cancels before review and during staging and removes incomplete copies', async () => {
  const { file, root, output, parent } = sample()
  const original = cacheSnapshot(root)
  const copy = new LegacyCopy(root)
  await expect(copy.preview(1, 2, file, AbortSignal.abort())).rejects.toThrow()
  const review = await copy.preview(1, 2, file)
  const controller = new AbortController()
  const mkdir = fs.mkdtempSync
  const watch = vi.spyOn(fs, 'mkdtempSync').mockImplementationOnce(((prefix: string) => {
    const folder = mkdir(prefix)
    controller.abort()
    return folder
  }) as typeof fs.mkdtempSync)
  await expect(copy.export(review.id, output, controller.signal)).rejects.toThrow()
  expect(watch).toHaveBeenCalledTimes(1)
  watch.mockRestore()
  expect(fs.readdirSync(parent).sort()).toEqual(['Cache', 'replacement.bin'])
  expect(cacheSnapshot(root)).toEqual(original)
  await expect(copy.export(review.id, output)).resolves.toMatchObject({ unchanged: 3 })
})
it('detects data corruption in a staged copy by reopening and comparing untouched groups', async () => {
  const { file, root, output, parent } = sample()
  const original = cacheSnapshot(root)
  const copy = new LegacyCopy(root)
  const review = await copy.preview(1, 2, file)
  const append = fs.appendFileSync
  vi.spyOn(fs, 'appendFileSync').mockImplementationOnce((name, bytes, options) => {
    append(name, bytes, options)
    const dat = fs.readFileSync(name)
    dat[520 + 8] ^= 1
    fs.writeFileSync(name, dat)
  })
  await expect(copy.export(review.id, output)).rejects.toThrow(/Untouched group/)
  expect(fs.readdirSync(parent).sort()).toEqual(['Cache', 'replacement.bin'])
  expect(cacheSnapshot(root)).toEqual(original)
})
