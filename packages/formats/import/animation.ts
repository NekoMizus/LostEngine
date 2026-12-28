import { smart } from '../legacy.ts'
import { readSet } from '../animation.ts'
import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { word } from './model.ts'

export type PackedFrame = { delay?: number; mask: Buffer; values: Buffer; base: Buffer; id: number }
export function skeleton(b: Buffer, profile = '468') {
  const r = new R(b),
    n = r.u8(),
    types = r.bytes(n)
  if (profile === '500' || profile === '681')
    check(
      r.bytes(n).every((n) => n < 2),
      'Invalid shadow flag',
    )
  if (profile === '681')
    check(
      r.bytes(2 * n).every((n) => n === 255),
      'Masked skeleton parts',
    )
  const sizes = r.bytes(n)
  check(
    types.every((t) => t <= 3 || t === 5),
    'Modern transform type',
  )
  const out = [Buffer.of(n), types]
  for (const len of sizes) out.push(Buffer.of(len), r.bytes(len))
  if (r.pos + 2 === b.length) check(r.u16() === 0, 'Extra skeleton data')
  r.end()
  return Buffer.concat(out)
}
export function setBytes(frames: PackedFrame[]) {
  const headers: Buffer[] = [],
    flags: Buffer[] = [],
    values: Buffer[] = []
  for (const f of frames) {
    check(
      f.id < 65535 && f.mask.length <= 255 && f.base.equals(frames[0].base),
      'Mismatched skeleton or frame outside the client range',
    )
    headers.push(word(f.id), Buffer.of(f.mask.length))
    flags.push(f.mask)
    values.push(f.values)
  }
  const n = frames.length
  const parts = [
    Buffer.concat(headers),
    Buffer.concat(flags),
    Buffer.concat(values),
    Buffer.from(frames.map((f) => f.delay ?? 1)),
  ]
  const bytes = Buffer.concat([word(n), ...parts, frames[0].base, ...parts.map((p) => word(p.length))])
  check(readSet(bytes).frames.length === n, 'Invalid animation set')
  return bytes
}

export function js5Frame(
  bytes: Buffer,
  bases: Map<number, Buffer>,
  id: number,
  profile = '468',
): PackedFrame {
  const r = new R(bytes)
  const hd = profile === '681'
  if (hd) check(r.u8() === 1, 'Unknown HD frame format')
  if (profile === 'os217') check(bytes.length <= 1788, 'Skeletal curve animation')
  const base = bases.get(r.u16())
  check(base, 'Unsupported or missing skeleton')
  const mask = r.bytes(r.u8())
  check(mask.length <= base[0] && mask.every((m) => m < 8), 'Unsupported tween mask or transform count')
  if (!hd && profile !== '500') return { id, base, mask, values: bytes.subarray(r.pos) }
  const values: number[] = []
  for (const [i, m] of mask.entries()) {
    const type = base[i + 1]
    for (const bit of [1, 2, 4])
      if (m & bit) {
        const n = bytes[r.pos] < 128 ? r.u8() - 64 : r.u16() - 49152
        if (hd) {
          // HD positions are quarter units. A full turn uses 4096 units
          // in the file, compared to 256 in the classic transform stream.
          const divisor = type === 2 ? 16 : type < 2 ? 4 : 1
          check(n % divisor === 0, 'Frame needs higher transform precision')
          smart(values, n / divisor, 'Frame delta')
        } else if (type === 2) {
          check(!(n & 0x700), 'Frame needs higher angle precision')
          smart(values, n & 255, 'Angle')
        } else smart(values, n, 'Frame delta')
      }
  }
  r.end()
  return { id, base, mask, values: Buffer.from(values) }
}

// Split legacy sets without rounding or synthesizing transform channels.
export function splitSet(bytes: Buffer) {
  const { frames } = readSet(bytes)
  const trailer = bytes.length - 8
  let flags = 2 + frames.length * 3,
    values = flags + bytes.readUInt16BE(trailer + 2)
  const base = bytes.subarray(values + bytes.readUInt16BE(trailer + 4) + frames.length, trailer)
  return frames.map(({ id, delay, masks }) => {
    const mask = bytes.subarray(flags, flags + masks.length)
    flags += mask.length
    const start = values
    for (const m of mask) for (const bit of [1, 2, 4]) if (m & bit) values += bytes[values] < 128 ? 1 : 2
    return { id, delay, mask, base, values: bytes.subarray(start, values) }
  })
}

export function readBase225(data: Buffer) {
  const n = data.readUInt16BE(data.length - 4)
  check(n <= 255 && data.length === n + data.readUInt16BE(data.length - 2) + 4, 'Invalid skeleton directory')
  return Buffer.concat([Buffer.of(n), data.subarray(0, -4)])
}

export function readFrame225(data: Buffer, bases: Map<number, Buffer>): PackedFrame {
  const r = new R(data)
  const id = r.u16(),
    base = bases.get(r.u16()),
    n = r.u8()
  check(
    base &&
      data.readUInt16BE(data.length - 8) === 5 &&
      data.readUInt16BE(data.length - 6) === n &&
      data.readUInt16BE(data.length - 2) === 1,
    'Invalid frame directory',
  )
  const mask = r.bytes(n),
    values = r.bytes(data.readUInt16BE(data.length - 4)),
    delay = r.u8()
  check(r.pos === data.length - 8, 'Invalid frame length')
  return { id, base, mask, values, delay }
}

export function writeBase225(base: Buffer) {
  return Buffer.concat([base.subarray(1), word(base[0]), word(base.length - 1 - base[0])])
}
export function writeFrame225(frame: PackedFrame, base: number) {
  const { id, mask, values, delay } = frame
  return Buffer.concat([
    word(id),
    word(base),
    Buffer.of(mask.length),
    mask,
    values,
    Buffer.of(delay ?? 1),
    word(5),
    word(mask.length),
    word(values.length),
    word(1),
  ])
}
