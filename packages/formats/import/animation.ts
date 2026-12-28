import { smart } from '../legacy.ts'
import { readSet } from '../animation.ts'
import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { word } from './model.ts'

export type PackedFrame = { delay?: number; mask: Buffer; values: Buffer; base: Buffer; id: number }
export class UnsupportedMotion extends Error {}
export function skeleton(b: Buffer, profile = '468') {
  const r = new R(b),
    n = r.u8(),
    types = r.bytes(n)
  if (profile === '500' || profile === '681')
    check(
      r.bytes(n).every((n) => n < 2),
      'Invalid shadow flag',
    )
  if (profile === '681' && !r.bytes(2 * n).every((n) => n === 255))
    throw new UnsupportedMotion('Masked skeleton parts')
  const sizes = r.bytes(n)
  if (!types.every((t) => t <= 3 || t === 5)) throw new UnsupportedMotion('Modern transform type')
  const out = [Buffer.of(n), types]
  for (const len of sizes) out.push(Buffer.of(len), r.bytes(len))
  if (profile === 'os217' && r.pos + 2 <= b.length) {
    if (r.u16() !== 0) throw new UnsupportedMotion('Skeletal curve animation')
  } else if (r.pos + 2 === b.length) check(r.u16() === 0, 'Extra skeleton data')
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
  losses?: Set<string>,
  // Sparse pairs of channel index and original (fractional) client value.
  preview?: number[],
): PackedFrame {
  const r = new R(bytes)
  const hd = profile === '681'
  if (hd) check(r.u8() === 1, 'Unknown HD frame format')
  if (profile === 'os217' && bytes.length > 1788) throw new UnsupportedMotion('Skeletal curve animation')
  const base = bases.get(r.u16())
  check(base, 'Unsupported or missing skeleton')
  let mask = r.bytes(r.u8())
  if ((hd || profile === '500') && losses && mask.some((m) => m > 7)) {
    check(
      mask.every((m) => m < 32),
      'Unknown tween flags',
    )
    losses.add('Tween flags removed')
    mask = Buffer.from(mask.map((m) => m & 7))
  }
  check(mask.length <= base[0] && mask.every((m) => m < 8), 'Unsupported tween mask or transform count')
  if (!hd && profile !== '500') return { id, base, mask, values: bytes.subarray(r.pos) }
  const values: number[] = []
  for (const [i, m] of mask.entries()) {
    const type = base[i + 1]
    for (let channel = 0; channel < 3; channel++)
      if (m & (1 << channel)) {
        const n = bytes[r.pos] < 128 ? r.u8() - 64 : r.u16() - 49152
        if (hd) {
          // HD positions are quarter units. A full turn uses 4096 units
          // in the file, compared to 256 in the classic transform stream.
          const divisor = type === 2 ? 16 : type < 2 ? 4 : 1
          if (n % divisor) {
            check(losses, 'Frame needs higher transform precision')
            losses.add('Sub-unit motion rounded to classic transforms')
            preview?.push(3 * i + channel, n / divisor)
          }
          smart(values, Math.sign(n) * Math.round(Math.abs(n) / divisor), 'Frame delta')
        } else if (type === 2) {
          if (n & 0x700) {
            check(losses, 'Frame needs higher angle precision')
            losses.add('Fine rotation rounded to classic angles')
            preview?.push(3 * i + channel, (n & 255) + (n & 0x700) / 2048)
          }
          smart(values, ((n & 255) + (n & 0x400 ? 1 : 0)) & 255, 'Angle')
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

// Quantise rotation channels independently. A set can contain unrelated
// sequences, so we never smooth between adjacent frames or change timing.
export function fitMotion(bytes: Buffer, step: number) {
  if (step === 1) return bytes
  const frames = splitSet(bytes)
  for (const f of frames) {
    const r = new R(f.values)
    const values: number[] = []
    for (const [i, mask] of f.mask.entries()) {
      for (const bit of [1, 2, 4]) {
        if (!(mask & bit)) continue
        const n = r.data[r.pos] < 128 ? r.u8() - 64 : r.u16() - 49152
        if (f.base[i + 1] !== 2) smart(values, n, 'Frame delta')
        else {
          const angle = ((n + 128) & 255) - 128
          const rounded = Math.sign(angle) * Math.round(Math.abs(angle) / step) * step
          smart(values, rounded || angle, 'Angle')
        }
      }
    }
    r.end()
    f.values = Buffer.from(values)
  }
  return setBytes(frames)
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
