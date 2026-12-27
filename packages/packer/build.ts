import { detect } from '../revisions/detect.ts'
import fs from 'node:fs'
import path from 'node:path'
import { crc32, gzipSync } from 'node:zlib'
import { mapCodec, runtimeAdapter } from '../revisions/index.ts'
import type { Ids } from '../formats/map.ts'
import { readText, walk } from '../core/files.ts'
export interface BuildPipeline {
  run(names: string[], output?: string, crcFile?: string): BuildResult
}
export type BuildResult = {
  output?: string
  squares: number
  streams: number
  verified: number
  bytes: number
  full?: boolean
  revision?: number
  log?: string
}
function record(key: string, value: Uint8Array) {
  const header = Buffer.alloc(7)
  header[0] = 1
  header.writeUInt16BE(key.length, 1)
  header.writeUInt32BE(value.length, 3)
  return Buffer.concat([header, Buffer.from(key), value])
}
export function idMap(root: string, kind: string) {
  return parseIds(readText(root, 'pack/' + kind + '.pack'), kind)
}
export function parseIds(text: string, kind: string) {
  const names = new Map<string, number>()
  const ids = new Set<number>()
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const m = /^(\d+)=(.+)$/.exec(line)
    if (!m || ids.has(+m[1]) || names.has(m[2])) throw Error('Invalid ' + kind + ' ID record ' + line)
    names.set(m[2], +m[1])
    ids.add(+m[1])
  }
  return names
}
export function mapIds(root: string): Ids {
  const ids = (k: string) => new Set(idMap(root, k).values())
  return { loc: ids('loc'), npc: ids('npc'), obj: ids('obj') }
}
export function mapNames(root: string) {
  return walk(root, 'maps')
    .filter((p) => /^maps\/m\d+_\d+\.jm2$/.test(p))
    .map((p) => path.basename(p, '.jm2'))
}
export class MapBuild implements BuildPipeline {
  root: string
  revision: number
  constructor(root: string, revision?: number) {
    this.root = fs.realpathSync(root)
    this.revision = detect(this.root, revision)
  }
  run(names: string[], output?: string, crcFile?: string) {
    const ids = mapIds(this.root),
      mapIndex = this.revision === 225 ? undefined : idMap(this.root, 'map')
    const codec = mapCodec(this.revision)
    if (!names.length) throw Error('No map squares found')
    const expected = new Map<string, number>()
    if (crcFile) {
      for (const line of fs.readFileSync(crcFile, 'ascii').trim().split(/\r?\n/)) {
        const [key, v] = line.split('=')
        expected.set(key, +v)
      }
    }
    const result: BuildResult = { squares: names.length, bytes: 0, streams: 0, verified: 0 }
    const manifest: Record<string, { size: number; crc: number; archiveId?: number }> = {}
    const tmp = output ? fs.mkdtempSync(path.join(output, 'maps-')) : null
    if (tmp) result.output = tmp
    try {
      if (tmp) fs.mkdirSync(path.join(tmp, 'server'))
      for (const name of names) {
        if (!/^m\d+_\d+$/.test(name)) throw Error('Invalid square')
        const streams = codec.encode(codec.parse(readText(this.root, 'maps/' + name + '.jm2'), ids))
        for (const [part, bytes] of Object.entries(streams)) {
          const key = part + name.slice(1),
            crc = crc32(bytes) | 0
          const client = part === 'm' || part === 'l'
          const archiveId = client ? mapIndex?.get(key) : undefined
          if (client && mapIndex && archiveId === undefined) throw Error('Missing map ID ' + key)
          if (crcFile && client && (this.revision === 289 || expected.has(key))) {
            if (crc !== expected.get(key)) throw Error('Historical checksum mismatch for ' + key)
            result.verified++
          }
          result.bytes += bytes.length
          result.streams++
          manifest[key] = { size: bytes.length, crc, archiveId }
          if (tmp) {
            fs.writeFileSync(path.join(tmp, key), bytes)
            fs.appendFileSync(path.join(tmp, 'server/maps'), record(key, bytes))
            if (client && mapIndex) {
              const zipped = gzipSync(bytes)
              zipped[9] = 0
              fs.writeFileSync(path.join(tmp, key + '.gz'), zipped)
            }
          }
        }
      }
      if (tmp) {
        fs.appendFileSync(path.join(tmp, 'server/maps'), record('ready', Uint8Array.of(1)))
        fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2))
      }
      return result
    } catch (err) {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
      throw err
    }
  }
}

// Both verified adapters use the append-only BlobStore. Don't assume that
// source format compatibility implies a compatible compiler output.
export function verifyStore(src: string, file: string, revision = 289) {
  if (runtimeAdapter(revision)?.store !== 'blob-v1')
    throw Error('Unsupported map store for revision ' + revision)
  const data = fs.readFileSync(file)
  const records = new Map<string, Buffer>()
  let pos = 0
  while (pos < data.length) {
    if (data.length - pos < 7) throw Error('Invalid map store header')
    const op = data[pos],
      keySize = data.readUInt16BE(pos + 1),
      size = data.readUInt32BE(pos + 3)
    pos += 7
    const name = data.toString('utf8', pos, pos + keySize)
    pos += keySize
    if (!keySize || pos + size > data.length || ![1, 2].includes(op)) throw Error('Invalid map store')
    if (op === 1) records.set(name, data.subarray(pos, pos + size))
    else records.delete(name)
    pos += size
  }
  const names = mapNames(src),
    ids = mapIds(src),
    codec = mapCodec(revision)
  if (!names.length) throw Error('No maps to verify')
  let verified = 0,
    bytes = 0
  for (const name of names) {
    const square = codec.parse(readText(src, 'maps/' + name + '.jm2'), ids)
    for (const [part, stream] of Object.entries(codec.encode(square))) {
      const k = part + name.slice(1)
      if (!records.get(k)?.equals(stream)) throw Error('Map store mismatch for ' + k)
      verified++
      bytes += stream.length
    }
  }
  if (records.size !== verified + 1 || !records.get('ready')?.equals(Uint8Array.of(1)))
    throw Error('Unexpected map streams or incomplete map store')
  return { squares: names.length, streams: verified, bytes, verified }
}
