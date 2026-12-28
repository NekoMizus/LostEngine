import bzip from 'seek-bzip'
import { gunzipSync } from 'node:zlib'
export class UnsupportedContainer extends Error {}
const limit = 32 * 1024 * 1024
export class Reader {
  data: Buffer
  pos = 0
  constructor(data: Buffer) {
    this.data = data
  }
  u8() {
    return this.data.readUInt8(this.pos++)
  }
  u16() {
    const n = this.data.readUInt16BE(this.pos)
    this.pos += 2
    return n
  }
  u24() {
    const n = this.data.readUIntBE(this.pos, 3)
    this.pos += 3
    return n
  }
  i32() {
    const n = this.data.readInt32BE(this.pos)
    this.pos += 4
    return n
  }
  str() {
    const end = this.data.indexOf(0, this.pos)
    if (end === -1) throw Error('Unterminated cache string')
    const str = new TextDecoder('windows-1252').decode(this.data.subarray(this.pos, end))
    this.pos = end + 1
    return str
  }
  bytes(n: number) {
    if (n < 0 || n > limit || n > this.data.length - this.pos) throw Error('Invalid payload length')
    this.pos += n
    return this.data.subarray(this.pos - n, this.pos)
  }
  s() {
    return this.data.readInt8(this.pos++)
  }
  short() {
    return (this.u16() << 16) >> 16
  }
  smart() {
    return this.data[this.pos] < 128 ? this.u8() : this.u16() - 32768
  }
  end() {
    if (this.pos !== this.data.length) throw Error('Unexpected trailing data at ' + this.pos)
  }
  wide() {
    return this.data[this.pos] < 128 ? this.u16() : this.i32() & 0x7fffffff
  }
}
function bunzip(payload: Buffer, length: number) {
  if (length > limit || length < 0) throw Error('Invalid BZip2 size')
  // seek-bzip interprets numeric zero as a request for a growing buffer.
  return bzip.decode(Buffer.concat([Buffer.from('BZh1'), payload]), Buffer.alloc(length))
}
export function unpackJs5(bytes: Buffer) {
  const r = new Reader(bytes)
  const type = r.u8(),
    size = r.i32()
  if (type > 2) throw new UnsupportedContainer('Unsupported JS5 compression ' + type)
  if (!type) return r.bytes(size)
  const expected = r.i32()
  if (expected < 0 || expected > limit) throw Error('Invalid JS5 output length or encrypted payload')
  const data = r.bytes(size)
  const output = type === 1 ? bunzip(data, expected) : gunzipSync(data, { maxOutputLength: limit })
  if (output.length !== expected) throw Error('JS5 length mismatch')
  return output
}
export function readIndex(data: Buffer) {
  const r = new Reader(data)
  const format = r.u8()
  if (format < 5 || format > 7) throw new UnsupportedContainer('Unsupported JS5 index protocol ' + format)
  if (format >= 6) r.i32()
  const flags = r.u8()
  if (flags > 15) throw new UnsupportedContainer('Unsupported JS5 index flags ' + flags)
  // Protocol 7 uses unsigned short or high-bit-tagged int for counts and ID deltas.
  const num = () => (format === 7 ? r.wide() : r.u16())
  function deltas(n: number) {
    if (n * 2 > data.length - r.pos) throw Error('Invalid JS5 index count')
    let id = 0
    return Array.from({ length: n }, (_, i) => {
      const delta = num()
      id += delta
      if ((i && !delta) || id > 0x7fffffff) throw Error('Invalid JS5 ID delta')
      return id
    })
  }
  const count = num()
  if (count > 1000000) throw new UnsupportedContainer('Unsupported extended group IDs')
  const ids = deltas(count)
  const names = flags & 1 ? ids.map(() => r.i32()) : undefined
  const crc = ids.map(() => r.i32())
  if (flags & 8) r.bytes(ids.length * 4)
  if (flags & 2) r.bytes(ids.length * 64)
  if (flags & 4) r.bytes(ids.length * 8)
  const version = ids.map(() => r.i32())
  const counts = ids.map(num)
  if (counts.reduce((s, n) => s + n, 0) > 1000000) throw Error('Index too large')
  const groups = new Map<
    number,
    { crc: number; version: number; files: number[]; name?: number; names?: number[] }
  >()
  ids.forEach((id, i) =>
    groups.set(id, { crc: crc[i], version: version[i], files: deltas(counts[i]), name: names?.[i] }),
  )
  if (flags & 1) for (const g of groups.values()) g.names = g.files.map(() => r.i32())
  if (r.pos !== data.length) throw Error('Unexpected JS5 index data')
  return groups
}
export function splitGroup(data: Buffer, files: number[]) {
  if (!files.length || files.length > 65535) throw Error('Invalid file count')
  if (files.length === 1) return [data]
  const chunks = data[data.length - 1]
  const table = data.length - 1 - chunks * files.length * 4
  if (!chunks || table < 0) throw Error('Invalid group table')
  const reader = new Reader(data)
  // Size each file before copying. A sparse table can contain millions of empty chunks.
  const offsets = new Uint32Array(files.length)
  function walk(output?: Buffer[]) {
    reader.pos = table
    let pos = 0
    for (let i = 0; i < chunks; i++) {
      let length = 0
      for (let j = 0; j < files.length; j++) {
        length += reader.i32()
        if (length < 0 || pos + length > table) throw Error('Invalid file chunk')
        if (output && length) data.copy(output[j], offsets[j], pos, pos + length)
        offsets[j] += length
        pos += length
      }
    }
    if (pos !== table) throw Error('JS5 group length mismatch')
  }
  walk()
  const filesOut = Array.from(offsets, (length) => Buffer.alloc(length))
  offsets.fill(0)
  walk(filesOut)
  return filesOut
}
export function jagFiles(raw: Buffer) {
  const r = new Reader(raw)
  const size = r.u24(),
    packed = r.u24(),
    whole = size !== packed
  const data = r.bytes(packed)
  const reader = new Reader(whole ? bunzip(data, size) : data)
  const records = Array.from({ length: reader.u16() }, () => ({
    hash: reader.i32(),
    size: reader.u24(),
    packed: reader.u24(),
  }))
  if (records.reduce((sum, g) => sum + g.size, 0) > limit) throw Error('JAG archive too large')
  return records.map(({ hash, size, packed }) => {
    const bytes = reader.bytes(packed)
    return { hash, data: whole ? bytes : bunzip(bytes, size) }
  })
}
