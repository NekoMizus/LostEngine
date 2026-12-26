import { key, type Square } from '../formats/map.ts'
class Writer {
  bytes: number[] = []
  byte(n: number) {
    this.bytes.push(n)
  }
  short(n: number) {
    this.bytes.push(n >> 8, n & 255)
  }
  smart(n: number) {
    if (n < 0 || n >= 32768) throw Error('Location delta out of range')
    if (n < 128) this.byte(n)
    else this.short(n + 32768)
  }
  finish() {
    return Uint8Array.from(this.bytes)
  }
}
// Uncompressed payloads consumed by the 289 server map store and client on-demand archives.
export function packMap(square: Square) {
  const m = new Writer(),
    l = new Writer(),
    n = new Writer(),
    o = new Writer()
  for (let i = 0; i < 16384; i++) {
    const t = square.land.get(i)
    if (t?.o) {
      m.byte(2 + 4 * t.shape + t.rotation)
      m.byte(t.o)
    }
    if (t?.flags) m.byte(49 + t.flags)
    if (t?.u) m.byte(81 + t.u)
    if (t?.h) {
      m.byte(1)
      m.byte(t.h)
    } else m.byte(0)
  }
  let id = -1,
    prev = 0
  for (const p of [...square.locs].sort((a, b) => a.id - b.id || key(a) - key(b))) {
    if (id !== p.id) {
      if (id !== -1) l.smart(0)
      l.smart(p.id - id)
      id = p.id
      prev = 0
    }
    l.smart(key(p) - prev + 1)
    prev = key(p)
    l.byte(p.shape * 4 + p.angle)
  }
  if (id !== -1) l.smart(0)
  l.smart(0)
  for (const [k, ids] of square.npcs) {
    n.short(k)
    n.byte(ids.length)
    for (const id of ids) n.short(id)
  }
  for (const [k, items] of square.objects) {
    o.short(k)
    o.byte(items.length)
    for (const item of items) {
      o.short(item.id)
      o.byte(item.count)
    }
  }
  return { m: m.finish(), l: l.finish(), n: n.finish(), o: o.finish() }
}
