import type { Tile } from '../map.ts'
import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'

export function terrain(b: Buffer, wide: boolean, visit: (k: number, t: Tile) => void, hd = false) {
  const r = new R(b)
  for (let k = 0; k < 16384; k++) {
    let h = 0,
      o = 0,
      u = 0,
      shape = 0,
      rotation = 0,
      flags = 0
    while (true) {
      const n = wide ? r.u16() : r.u8()
      if (n === 0) break
      if (n === 1) {
        h = r.u8()
        check(h !== 0, 'Explicit zero height')
        break
      }
      if (n < 50) {
        o = wide ? r.u16() : r.u8()
        shape = o ? (n - 2) >> 2 : 0
        rotation = o ? (n - 2) & 3 : 0
      } else if (n < 82) flags = n - 49
      else u = n - 81
    }
    if (h || o || u || flags) visit(k, { h, o, u, shape, rotation, flags })
  }
  // HD stores independent atmosphere, lights and environment records
  // after the fixed four planes. Only the tile prefix belongs in JM2.
  if (hd && r.pos < b.length) {
    const minimum = new Map([
      [0, 2],
      [1, 2],
      [2, 4],
      [128, 11],
      [129, 5],
    ])
    check(b.length - r.pos >= (minimum.get(b[r.pos]) ?? Infinity), 'Unknown or truncated HD environment data')
  } else r.end()
  return r.pos
}
export function scenery(b: Buffer, visit: (k: number, id: number, shape: number, angle: number) => void) {
  const r = new R(b)
  let id = -1
  while (true) {
    let delta = 0,
      v
    do {
      v = r.smart()
      delta += v
    } while (v === 32767)
    if (!delta) break
    id += delta
    let k = 0
    for (let d = r.smart(); d; d = r.smart()) {
      k += d - 1
      const info = r.u8()
      check(k < 16384 && info < 92, 'Unsupported scenery placement')
      visit(k, id, info >> 2, info & 3)
    }
  }
  r.end()
}
