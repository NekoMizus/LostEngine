import fs from 'node:fs'
import path from 'node:path'
import { createHash, hash, randomUUID } from 'node:crypto'
import { crc32, gunzipSync, gzipSync } from 'node:zlib'
import { setImmediate } from 'node:timers/promises'
import { pipeline } from 'node:stream/promises'
import { filePath } from '../core/files.ts'
import { DiskCache, type CacheGroup } from './disk.ts'

const dataName = 'main_file_cache.dat'
const indexName = (archive: number) => 'main_file_cache.idx' + archive
const maxDecoded = 32 * 1024 * 1024
// Engine 289 FileStream.read rejects larger entries even when the 24-bit index can store them.
const maxPacked = 2_000_000
const lastSector = 0xffffff

export type LegacySource = { root: string; groups: (CacheGroup & { archive: number })[] }
type Summary = { size: number; crc: number; packed: number; gzipCrc: number; sectors: number }
export type CacheCopyReview = {
  id: string
  archive: number
  group: number
  payload: string
  version: number
  before: Summary
  after: Summary
  groups: number
}
export type CacheCopyResult = { destination: string; unchanged: number }
function legacy(folder: string) {
  const disk = new DiskCache(folder)
  const names = fs.readdirSync(disk.info.root)
  if (
    disk.info.revision !== 289 ||
    names.some((name) => /^main_file_cache\.idx\d+$/.test(name) && !/^main_file_cache\.idx[0-4]$/.test(name))
  ) {
    throw Error('Choose a legacy 289 cache with indexes 0–4. JS5 and extended archives are unsupported.')
  }
  if (fs.statSync(disk.data).size > (lastSector + 1) * 520)
    throw Error('Cache exceeds the 24-bit sector limit.')
  return disk
}
function files(disk: DiskCache) {
  return [dataName, ...disk.info.archives.map(indexName)]
}
function payload(file: string) {
  if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== file)
    throw Error('Choose a regular uncompressed file.')
  const size = fs.statSync(file).size
  if (size > maxDecoded) throw Error('Uncompressed payload exceeds 32 MiB.')
  const bytes = fs.readFileSync(file)
  if (bytes.length !== size) throw Error('Payload changed while reading.')
  return bytes
}
function decode(raw: Buffer) {
  if (raw.length < 22 || raw[0] !== 31 || raw[1] !== 139 || raw[2] !== 8 || !raw.readUInt16BE(raw.length - 2))
    throw Error('Expected gzip data with a nonzero two-byte version trailer.')
  if (raw.length > maxPacked) throw Error('Packed group exceeds 2,000,000 bytes.')
  const gzip = raw.subarray(0, -2)
  // With info:true Node also reports the number of bytes consumed, excluding any padding.
  const { buffer: data, engine } = gunzipSync(gzip, {
    info: true,
    maxOutputLength: maxDecoded,
  }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }
  // The gzip footer must describe this entire payload.
  if (
    engine.bytesWritten !== gzip.length ||
    gzip.readUInt32LE(gzip.length - 4) !== data.length ||
    gzip.readUInt32LE(gzip.length - 8) !== crc32(data)
  )
    throw Error('Invalid gzip footer or unexpected trailer.')
  return data
}
function summary(raw: Buffer, data: Buffer): Summary {
  return {
    size: data.length,
    crc: crc32(data),
    packed: raw.length,
    gzipCrc: crc32(raw.subarray(0, -2)),
    sectors: Math.ceil(raw.length / 512),
  }
}
async function snapshot(disk: DiskCache, signal?: AbortSignal) {
  const digest = createHash('sha256')
  for (const name of files(disk)) {
    const file = filePath(disk.info.root, name)
    digest.update(JSON.stringify([name, fs.statSync(file).size]))
    for await (const bytes of fs.createReadStream(file, { signal, highWaterMark: 1024 * 1024 }))
      digest.update(bytes)
  }
  return digest.digest('hex')
}
function entry(size: number, sector: number) {
  const bytes = Buffer.alloc(6)
  bytes.writeUIntBE(size, 0, 3)
  bytes.writeUIntBE(sector, 3, 3)
  return bytes
}
type Replacement = { archive: number; group: number; first: number; raw: Buffer }
async function checkChains(
  disk: DiskCache,
  signal?: AbortSignal,
  compare?: Replacement & { source: DiskCache; data: Buffer },
) {
  let count = 0
  const visited = new Uint8Array(Math.ceil(fs.statSync(disk.data).size / 520))
  if (compare && files(disk).join() !== files(compare.source).join()) throw Error('Cache indexes changed.')
  for (const archive of disk.info.archives) {
    const idx = disk.index(archive)
    const original = compare?.source.index(archive)
    if (compare && original) {
      const expected = Buffer.from(original)
      if (archive === compare.archive)
        entry(compare.raw.length, compare.first).copy(expected, compare.group * 6)
      if (!idx.equals(expected)) throw Error('Unexpected index change in archive ' + archive)
    }
    for (let offset = 0; offset < idx.length; offset += 6) {
      const id = offset / 6
      if (!idx.readUIntBE(offset, 3)) {
        if (idx.readUIntBE(offset + 3, 3)) throw Error('Empty group points to a sector in archive ' + archive)
        continue
      }
      if (count++ % 128 === 0) {
        await setImmediate()
        signal?.throwIfAborted()
      }
      const bytes = disk.raw(archive, id, idx, visited)
      if (compare) {
        if (compare.archive === archive && compare.group === id) {
          if (!bytes.equals(compare.raw) || !decode(bytes).equals(compare.data))
            throw Error('Replacement verification failed.')
        } else if (!bytes.equals(compare.source.raw(archive, id, original)))
          throw Error('Untouched group changed in archive ' + archive + ', group ' + id)
      }
    }
  }
  return count
}
function append(folder: string, replacement: Replacement) {
  const { first, archive, group, raw } = replacement
  const file = filePath(folder, dataName)
  const padding = first * 520 - fs.statSync(file).size
  if (padding < 0 || padding >= 520) throw Error('Cache size changed during export.')
  const count = Math.ceil(raw.length / 512)
  const bytes = Buffer.alloc(padding + count * 520)
  for (let part = 0; part < count; part++) {
    const pos = padding + part * 520
    bytes.writeUInt16BE(group, pos)
    bytes.writeUInt16BE(part, pos + 2)
    bytes.writeUIntBE(part + 1 < count ? first + part + 1 : 0, pos + 4, 3)
    bytes[pos + 7] = archive + 1
    raw.copy(bytes, pos + 8, part * 512, (part + 1) * 512)
  }
  fs.appendFileSync(file, bytes)
  const fd = fs.openSync(filePath(folder, indexName(archive)), 'r+')
  try {
    if (fs.writeSync(fd, entry(raw.length, first), 0, 6, group * 6) !== 6)
      throw Error('Incomplete cache index write.')
  } finally {
    fs.closeSync(fd)
  }
}
function destinationParent(destination: string, root: string) {
  const parent = path.dirname(destination)
  if (
    path.resolve(destination) !== destination ||
    fs.realpathSync(parent) !== parent ||
    destination === root ||
    destination.startsWith(root + path.sep)
  )
    throw Error('Choose a new folder outside the original cache, without linked parents.')
  if (fs.lstatSync(destination, { throwIfNoEntry: false }))
    throw Error('Destination already exists. Choose a new folder.')
  return parent
}
export class LegacyCopy {
  source: LegacySource
  private pending?: {
    review: CacheCopyReview
    change: Replacement
    fingerprint: string
    file: string
    payloadHash: string
  }
  constructor(folder: string) {
    const cache = legacy(folder)
    const groups = cache.info.archives
      .filter((a) => a !== 0)
      .flatMap((archive) => cache.groups(archive).map((group) => ({ ...group, archive })))
    if (!groups.length) throw Error('No non-JAG groups in this cache.')
    this.source = { root: cache.info.root, groups }
  }
  async preview(archive: number, group: number, file: string, signal?: AbortSignal) {
    this.pending = undefined
    signal?.throwIfAborted()
    if (!this.source.groups.some((g) => g.archive === archive && g.id === group))
      throw Error('Choose an existing group in archive 1–4.')
    const disk = legacy(this.source.root)
    const data = payload(file)
    const fingerprint = await snapshot(disk, signal)
    const current = disk.raw(archive, group)
    const before = summary(current, decode(current))
    const version = current.readUInt16BE(current.length - 2)
    let encoded
    try {
      encoded = gzipSync(data, { maxOutputLength: maxPacked - 2 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE')
        throw Error('Packed group exceeds 2,000,000 bytes.')
      throw error
    }
    encoded[9] = 0 // Match the legacy packer's OS byte.
    const raw = Buffer.concat([encoded, current.subarray(-2)])
    if (!decode(raw).equals(data)) throw Error('Payload compression failed.')
    const after = summary(raw, data)
    const first = Math.ceil(fs.statSync(disk.data).size / 520)
    if (first < 1 || first + after.sectors - 1 > lastSector) throw Error('No room for the new cache sectors.')
    const groups = await checkChains(disk, signal)
    if ((await snapshot(legacy(this.source.root), signal)) !== fingerprint)
      throw Error('Cache changed during review.')
    const review = {
      id: randomUUID(),
      archive,
      group,
      payload: path.basename(file),
      version,
      before,
      after,
      groups,
    }
    this.pending = {
      review,
      change: { archive, group, first, raw },
      fingerprint,
      file,
      payloadHash: hash('sha256', data),
    }
    return review
  }
  async export(id: string, destination: string, signal?: AbortSignal): Promise<CacheCopyResult> {
    const pending = this.pending
    if (!pending || pending.review.id !== id) throw Error('Review the replacement first.')
    signal?.throwIfAborted()
    const { root } = this.source
    const parent = destinationParent(destination, root)
    const original = legacy(root)
    const data = payload(pending.file)
    if (
      hash('sha256', data) !== pending.payloadHash ||
      (await snapshot(original, signal)) !== pending.fingerprint
    )
      throw Error('Cache or payload changed. Review the replacement again.')
    signal?.throwIfAborted()
    destinationParent(destination, root)
    const stage = fs.mkdtempSync(path.join(parent, '.lostengine-cache-'))
    try {
      for (const name of files(original)) {
        await pipeline(
          fs.createReadStream(filePath(root, name)),
          fs.createWriteStream(path.join(stage, name), { flags: 'wx', mode: 0o600 }),
          { signal },
        )
      }
      if ((await snapshot(legacy(stage), signal)) !== pending.fingerprint)
        throw Error('Staged cache differs from the original.')
      append(stage, pending.change)
      const verified = await checkChains(legacy(stage), signal, { source: original, data, ...pending.change })
      if (
        verified !== pending.review.groups ||
        (await snapshot(legacy(root), signal)) !== pending.fingerprint ||
        hash('sha256', payload(pending.file)) !== pending.payloadHash
      )
        throw Error('Input changed during export. Review the replacement again.')
      signal?.throwIfAborted()
      destinationParent(destination, root)
      fs.renameSync(stage, destination)
      this.pending = undefined
      return { destination, unchanged: verified - 1 }
    } catch (error) {
      fs.rmSync(stage, { recursive: true, force: true })
      throw error
    }
  }
}
