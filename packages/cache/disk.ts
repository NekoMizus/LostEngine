import fs from 'node:fs'
import path from 'node:path'
import { crc32, gunzipSync } from 'node:zlib'
import { filePath } from '../core/files.ts'
import { legacy, js5 } from '../revisions/index.ts'
import { jagFiles, readIndex, splitGroup, unpackJs5 } from './container.ts'
import { cacheDefinition } from './definitions.ts'
import type { Definition } from '../formats/definitions.ts'

export type CacheInfo = { root: string; revision: number; archives: number[] }
export type CacheFile = {
  id: number
  size: number
  crc: number
  preview: string
  error?: string
  definition?: Definition
}
export type CacheGroup = { id: number; size: number }
export interface CacheProvider {
  info: CacheInfo
  groups(archive: number): CacheGroup[]
  inspect(archive: number, id: number): CacheFile[]
}
export class DiskCache implements CacheProvider {
  info: CacheInfo
  data: string
  indices = new Map<number, ReturnType<typeof readIndex>>()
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
    if (fs.statSync(file).size > 6 * 65536) throw Error('Unsupported extended group IDs')
    return fs.readFileSync(file)
  }
  groups(archive: number) {
    const idx = this.index(archive)
    const groups: CacheGroup[] = []
    for (let pos = 0; pos + 6 <= idx.length; pos += 6) {
      const size = idx.readUIntBE(pos, 3)
      if (size) groups.push({ id: pos / 6, size })
    }
    return groups
  }
  raw(archive: number, id: number) {
    const idx = this.index(archive)
    if (!Number.isInteger(id) || id < 0 || id * 6 + 6 > idx.length) throw Error('No such group')
    let sector = idx.readUIntBE(id * 6 + 3, 3)
    const bytes = Buffer.alloc(idx.readUIntBE(id * 6, 3))
    const fd = fs.openSync(this.data, 'r')
    try {
      const block = Buffer.alloc(520)
      for (let pos = 0; pos < bytes.length; pos += 512) {
        const n = Math.min(512, bytes.length - pos)
        if (
          !sector ||
          fs.readSync(fd, block, 0, n + 8, sector * 520) !== n + 8 ||
          block.readUInt16BE() !== id ||
          block.readUInt16BE(2) !== pos / 512 ||
          block[7] !== archive + Number(this.info.revision === 289)
        )
          throw Error('Invalid cache sector ' + sector)
        block.copy(bytes, pos, 8, 8 + n)
        sector = block.readUIntBE(4, 3)
      }
    } finally {
      fs.closeSync(fd)
    }
    return bytes
  }
  inspect(archive: number, id: number) {
    const raw = this.raw(archive, id)
    const file = (id: number, bytes: Buffer): CacheFile => ({
      id,
      size: bytes.length,
      crc: crc32(bytes),
      preview: bytes.subarray(0, 32).toString('hex'),
    })
    if (this.info.revision === 289) {
      if (archive === 0) return jagFiles(raw).map((f) => file(f.hash, f.data))
      return [file(id, gunzipSync(raw.subarray(0, -2), { maxOutputLength: 32 * 1024 * 1024 }))]
    }
    if (!this.indices.has(archive)) this.indices.set(archive, readIndex(unpackJs5(this.raw(255, archive))))
    const group = this.indices.get(archive)!.get(id)
    if (!group) throw Error('Group missing from reference table')
    const length = raw.readUInt32BE(1) + (raw[0] ? 9 : 5)
    if (length > raw.length || (crc32(raw.subarray(0, length)) | 0) !== group.crc)
      throw Error('Group checksum mismatch')
    const files = splitGroup(unpackJs5(raw), group.files)
    return files.map((data, i) => {
      const result = file(group.files[i], data)
      if (archive === 16 || archive === 19) {
        try {
          result.definition = cacheDefinition(archive === 16 ? 'loc' : 'obj', id * 256 + result.id, data)
        } catch (e) {
          result.error = (e as Error).message
        }
      }
      return result
    })
  }
}
