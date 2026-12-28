import fs from 'node:fs'
import { decryptGroup } from './keys.ts'
import path from 'node:path'
import { crc32, gunzipSync } from 'node:zlib'
import { filePath } from '../core/files.ts'
import { legacy, js5 } from '../revisions/index.ts'
import { jagFiles, readIndex, splitGroup, unpackJs5, UnsupportedContainer } from './container.ts'
import { cacheDefinition, definitionLayout, RecordFailure, type Js5Profile } from './definitions.ts'
import type { Definition } from '../formats/definitions.ts'

export type CacheInfo = { root: string; revision: number; archives: number[] }
export type CacheFile = {
  id: number
  size: number
  crc: number
  preview: string
  error?: string
  definition?: Definition
  partial?: Definition
  status?: 'unsupported' | 'damaged'
  opcode?: number
  offset?: number
  previewOffset?: number
}
export type CacheGroup = { id: number; size: number }
export interface CacheProvider {
  info: CacheInfo
  groups(archive: number): CacheGroup[]
  inspect(archive: number, id: number, profile?: Js5Profile): CacheFile[]
}
export class ContainerFailure extends Error {
  status: 'unsupported' | 'damaged'
  preview: string
  constructor(cause: unknown, raw?: Buffer) {
    super((cause as Error).message)
    this.status = cause instanceof UnsupportedContainer ? 'unsupported' : 'damaged'
    this.preview = raw?.subarray(0, 32).toString('hex') ?? ''
  }
}
function file(id: number, bytes: Buffer): CacheFile {
  return { id, size: bytes.length, crc: crc32(bytes), preview: bytes.subarray(0, 32).toString('hex') }
}
export function checkProfile(profile: Js5Profile) {
  if (!['500', '468', '681', 'os217'].includes(profile)) throw Error('Unknown JS5 profile')
}
export class DiskCache implements CacheProvider {
  info: CacheInfo
  data: string
  constructor(dir: string) {
    const root = fs.realpathSync(dir)
    const modern = fs.existsSync(path.join(root, 'main_file_cache.dat2'))
    const profile = modern ? js5 : legacy
    this.data = filePath(root, 'main_file_cache.dat' + (modern ? '2' : ''))
    const archives = fs
      .readdirSync(root)
      .flatMap((f) => {
        const id = /^main_file_cache\.idx(\d+)$/.exec(f)?.[1]
        return id && +id < 255 ? [+id] : []
      })
      .sort((a, b) => a - b)
    if (!archives.length) throw Error('No cache indexes found')
    this.info = { root, revision: profile.revision, archives }
  }
  index(archive: number) {
    if (!Number.isInteger(archive) || (archive !== 255 && !this.info.archives.includes(archive)))
      throw Error('Unknown archive')
    const file = filePath(this.info.root, 'main_file_cache.idx' + archive)
    if (fs.statSync(file).size > (this.info.revision === 289 ? 6 * 65536 : 16 * 1024 ** 2))
      throw new UnsupportedContainer('Unsupported extended group IDs')
    const idx = fs.readFileSync(file)
    if (idx.length % 6) throw Error('Truncated cache index')
    return idx
  }
  groups(archive: number, idx: Buffer = this.index(archive)) {
    const groups: CacheGroup[] = []
    for (let pos = 0; pos + 6 <= idx.length; pos += 6) {
      const size = idx.readUIntBE(pos, 3)
      if (size) groups.push({ id: pos / 6, size })
    }
    return groups
  }
  raw(archive: number, id: number, idx: Buffer = this.index(archive), visited?: Uint8Array) {
    if (!Number.isInteger(id) || id < 0 || id * 6 + 6 > idx.length) throw Error('No such group')
    let sector = idx.readUIntBE(id * 6 + 3, 3)
    const bytes = Buffer.alloc(idx.readUIntBE(id * 6, 3))
    const fd = fs.openSync(this.data, 'r')
    try {
      const block = Buffer.alloc(520)
      const header = id > 65535 ? 10 : 8
      const payload = 520 - header
      for (let pos = 0; pos < bytes.length; pos += payload) {
        const n = Math.min(payload, bytes.length - pos)
        if (
          !sector ||
          fs.readSync(fd, block, 0, n + header, sector * 520) !== n + header ||
          block.readUIntBE(0, header - 6) !== id ||
          block.readUInt16BE(header - 6) !== pos / payload ||
          block[header - 1] !== archive + Number(this.info.revision === 289)
        )
          throw Error('Invalid cache sector ' + sector)
        if (visited) {
          if (visited[sector] !== 0) throw Error('Repeated or out-of-range cache sector ' + sector)
          visited[sector] = 1
        }
        block.copy(bytes, pos, header, header + n)
        sector = block.readUIntBE(header - 4, 3)
      }
      if (visited && sector) throw Error('Nonzero final sector link for group ' + id)
    } finally {
      fs.closeSync(fd)
    }
    return bytes
  }
  reference(archive: number) {
    let raw
    try {
      raw = this.raw(255, archive)
      return readIndex(unpackJs5(raw))
    } catch (error) {
      throw new ContainerFailure(error, raw)
    }
  }
  payloads(
    archive: number,
    id: number,
    index: Buffer,
    reference: ReturnType<typeof readIndex>,
    key?: number[],
  ) {
    let raw
    const group = reference.get(id)
    try {
      raw = this.raw(archive, id, index)
      if (!group) throw Error('Group missing from reference table')
      if (raw.length < 5) throw Error('Truncated JS5 container')
      const length = raw.readUInt32BE(1) + (raw[0] ? 9 : 5)
      if (raw.length !== length && raw.length !== length + 2) throw Error('Invalid JS5 container length')
      if ((crc32(raw.subarray(0, length)) | 0) !== group.crc) throw Error('Group checksum mismatch')
      const bytes = raw.subarray(0, length)
      const files = splitGroup(unpackJs5(key ? decryptGroup(bytes, key) : bytes), group.files)
      return { group, files }
    } catch (error) {
      throw new ContainerFailure(error, raw)
    }
  }
  *records(
    archive: number,
    id: number,
    profile: Js5Profile,
    index: Buffer,
    reference: ReturnType<typeof readIndex>,
  ): Generator<CacheFile> {
    const { group, files } = this.payloads(archive, id, index, reference)
    const layout = definitionLayout(profile, archive, id)
    for (const [i, data] of files.entries()) {
      const result = file(group.files[i], data)
      if (!layout) {
        result.status = 'unsupported'
        result.error = 'No definition layout for this archive and group'
      } else {
        try {
          result.definition = cacheDefinition(layout.kind, layout.base + result.id, data, profile)
        } catch (e) {
          if (!(e instanceof RecordFailure)) throw e
          result.error = e.message
          result.status = e.status
          result.partial = e.partial
          result.opcode = e.opcode
          result.offset = e.offset
          result.previewOffset = Math.max(0, Math.min(data.length - 32, e.offset - 8))
          result.preview = data.subarray(result.previewOffset, result.previewOffset + 32).toString('hex')
        }
      }
      yield result
    }
  }
  inspect(archive: number, id: number, profile: Js5Profile = '500') {
    if (this.info.revision === 289) {
      const raw = this.raw(archive, id)
      if (archive === 0) return jagFiles(raw).map((f) => file(f.hash, f.data))
      return [file(id, gunzipSync(raw.subarray(0, -2), { maxOutputLength: 32 * 1024 * 1024 }))]
    }
    checkProfile(profile)
    return Array.from(this.records(archive, id, profile, this.index(archive), this.reference(archive)))
  }
}
