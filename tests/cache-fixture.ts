import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'

const word = (n: number) => Buffer.of(n >> 8, n)
const int = (n: number) => Buffer.of(n >> 24, n >> 16, n >> 8, n)
const raw = (b: Buffer) => Buffer.concat([Buffer.of(0), int(b.length), b])
function mixed(files: Buffer[]) {
  return Buffer.concat([
    ...files,
    ...files.map((f, i) => int(f.length - (files[i - 1]?.length ?? 0))),
    Buffer.of(1),
  ])
}

// Build real sector chains, with one protocol-6 reference table per archive.
export function sampleCache(root: string, large = false, artwork?: Record<number, (Buffer | Buffer[])[]>) {
  fs.mkdirSync(root, { recursive: true })
  const sectors = [Buffer.alloc(520)]
  const master = Buffer.alloc((artwork ? 27 : 20) * 6)
  function write(archive: number, id: number, bytes: Buffer, idx: Buffer) {
    idx.writeUIntBE(bytes.length, id * 6, 3)
    idx.writeUIntBE(sectors.length, id * 6 + 3, 3)
    for (let pos = 0; pos < bytes.length; pos += 512) {
      const sector = Buffer.alloc(520)
      sector.writeUInt16BE(id, 0)
      sector.writeUInt16BE(pos / 512, 2)
      sector.writeUIntBE(pos + 512 < bytes.length ? sectors.length + 1 : 0, 4, 3)
      sector[7] = archive
      bytes.copy(sector, 8, pos, pos + 512)
      sectors.push(sector)
    }
  }
  function index(a: number, groups: { body: Buffer; count?: number; badCrc?: boolean }[]) {
    const idx = Buffer.alloc(groups.length * 6)
    const counts = groups.map((g) => g.count ?? 1)
    const meta = Buffer.concat([
      Buffer.of(6),
      int(1),
      Buffer.of(0),
      word(groups.length),
      ...groups.map((_, i) => word(i ? 1 : 0)),
      ...groups.map((g) => int(crc32(g.body) ^ Number(!!g.badCrc))),
      ...groups.map(() => int(1)),
      ...counts.map(word),
      ...counts.flatMap((n) => Array.from({ length: n }, (_, i) => word(i ? 1 : 0))),
    ])
    write(255, a, raw(meta), master)
    groups.forEach((g, i) => write(a, i, g.body, idx))
    fs.writeFileSync(path.join(root, 'main_file_cache.idx' + a), idx)
  }
  if (artwork) {
    for (const [archive, groups] of Object.entries(artwork))
      index(
        +archive,
        groups.map((bytes) =>
          Array.isArray(bytes) ? { body: raw(mixed(bytes)), count: bytes.length } : { body: raw(bytes) },
        ),
      )
    fs.writeFileSync(path.join(root, 'main_file_cache.idx255'), master)
    fs.writeFileSync(path.join(root, 'main_file_cache.dat2'), Buffer.concat(sectors))
    return
  }
  const name = Buffer.concat([Buffer.of(2), Buffer.from('Brass weights'), Buffer.of(0)])
  const valid = Buffer.concat([name, Buffer.of(1, 0, 4, 11, 12), int(123), Buffer.of(0)])
  const unknown = Buffer.concat([
    name,
    Buffer.of(11),
    Buffer.alloc(36, 16),
    Buffer.of(254, 2),
    Buffer.from('Ignored'),
    Buffer.alloc(40),
  ])
  index(19, [
    { body: raw(mixed([valid, unknown, Buffer.of(1, 2), valid])), count: 4 },
    { body: Buffer.concat([Buffer.of(3), int(1), int(1), Buffer.of(123)]) },
    { body: raw(valid), badCrc: true },
    { body: Buffer.concat([Buffer.of(0), int(8), Buffer.of(1)]) },
  ])
  index(18, [{ body: raw(Buffer.of(1, 2, 0, 1, 0, 2, 95, 0, 50, 0)) }])
  if (large) {
    const bytes = raw(mixed(Array.from({ length: 80 }, () => Buffer.of(200, 0))))
    index(
      16,
      Array.from({ length: 2500 }, () => ({ body: bytes, count: 80 })),
    )
  }
  fs.writeFileSync(path.join(root, 'main_file_cache.idx255'), master)
  fs.writeFileSync(path.join(root, 'main_file_cache.dat2'), Buffer.concat(sectors))
}
