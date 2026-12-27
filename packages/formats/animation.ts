import type { Model } from './model.ts'
import { anglePair, assetLimit, binary, integer, smart, word } from './legacy.ts'

type Bone = { type: number; labels: Uint8Array }
type Transform = Bone & { values: number[] }
export type Frame = { id: number; delay: number; steps: Transform[] }
export type Keyframe = { id: number; delay: number; masks: number[]; values: number[][] }
export type AnimationSet = { skeleton: Bone[]; frames: Keyframe[] }

// Retain explicit masks and group counts. A missing pivot is only inferred at playback.
export function readSet(bytes: Uint8Array): AnimationSet {
  if (bytes.length < 11 || bytes.length > assetLimit) throw Error('Invalid animation size.')
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    end = bytes.length - 8
  const total = v.getUint16(0)
  const headEnd = 2 + v.getUint16(end),
    flagsEnd = headEnd + v.getUint16(end + 2),
    valuesEnd = flagsEnd + v.getUint16(end + 4),
    delaysEnd = valuesEnd + v.getUint16(end + 6)
  if (headEnd !== 2 + total * 3 || delaysEnd !== valuesEnd + total || delaysEnd >= end)
    throw Error('Invalid animation sections.')
  let base = delaysEnd
  const count = v.getUint8(base++)
  const types = bytes.subarray(base, base + count)
  base += count
  const skeleton = Array.from(types, (type) => {
    const size = v.getUint8(base++)
    const labels = new Uint8Array(bytes.buffer, bytes.byteOffset + base, size)
    base += size
    return { type, labels }
  })
  if (base !== end) throw Error('Invalid animation skeleton')
  let flags = headEnd,
    data = flagsEnd
  function delta() {
    if (data >= valuesEnd) throw Error('Truncated animation value.')
    if (v.getUint8(data) < 128) return v.getUint8(data++) - 64
    data += 2
    return v.getUint16(data - 2) - 49152
  }
  const frames: Keyframe[] = []
  for (let i = 0; i < total; i++) {
    const id = v.getUint16(2 + i * 3),
      groups = v.getUint8(4 + i * 3)
    if (groups > count || flags + groups > flagsEnd) throw Error('Missing transform')
    const masks = Array.from(bytes.subarray(flags, flags + groups))
    flags += groups
    const values = masks.map((mask, j) => {
      if (mask > 7) throw Error('Unsupported transform mask.')
      return [1, 2, 4].map((bit) => (mask & bit ? delta() : types[j] === 3 ? 128 : 0))
    })
    frames.push({ id, delay: bytes[valuesEnd + i], masks, values })
  }
  if (flags !== flagsEnd || data !== valuesEnd) throw Error('Invalid animation stream length.')
  return { skeleton, frames }
}

export function playback(skeleton: Bone[], frame: Keyframe): Frame {
  const steps: Transform[] = []
  let last = -1
  for (const [j, mask] of frame.masks.entries()) {
    if (!mask) continue
    if (skeleton[j].type !== 0)
      for (let k = j - 1; k > last; k--)
        if (skeleton[k].type === 0) {
          steps.push({ ...skeleton[k], values: [0, 0, 0] })
          break
        }
    steps.push({ ...skeleton[j], values: frame.values[j] })
    last = j
  }
  return { id: frame.id, delay: frame.delay, steps }
}

export function decodeSet(bytes: Uint8Array) {
  const { skeleton, frames } = readSet(bytes)
  return frames.map((f) => playback(skeleton, f))
}

export function checkSkeleton(skeleton: Bone[]) {
  integer(skeleton.length, 1, 255, 'Skeleton size')
  for (const { type, labels } of skeleton) {
    if (![0, 1, 2, 3].includes(type))
      throw Error(
        'Read-only skeleton · unsupported transform type ' + type + (type === 5 ? ' (face alpha).' : '.'),
      )
    integer(labels.length, 0, 255, 'Label count')
  }
}

export function encodeSet({ skeleton, frames }: AnimationSet) {
  checkSkeleton(skeleton)
  integer(frames.length, 1, 255, 'Sequence length')
  const head: number[] = [],
    flags: number[] = [],
    data: number[] = [],
    delays: number[] = [],
    trailer: number[] = []
  const base = [skeleton.length, ...skeleton.map((b) => b.type)]
  for (const b of skeleton) base.push(b.labels.length, ...b.labels)
  const ids = new Set<number>()
  word(head, frames.length)
  for (const { id, delay, masks, values } of frames) {
    if (ids.has(id)) throw Error('Duplicate frame ID.')
    ids.add(id)
    word(head, integer(id, 0, 32767, 'Frame ID'))
    head.push(integer(masks.length, 0, skeleton.length, 'Transform count'))
    delays.push(integer(delay, 0, 255, 'Frame delay'))
    if (values.length !== masks.length) throw Error('Inconsistent transform count.')
    for (const [j, mask] of masks.entries()) {
      flags.push(integer(mask, 0, 7, 'Transform mask'))
      if (values[j].length !== 3) throw Error('Expected three channels.')
      values[j].forEach((value, k) => {
        if (mask & (1 << k)) smart(data, value, 'Transform delta')
        else if (value !== (skeleton[j].type === 3 ? 128 : 0))
          throw Error('Value missing from transform mask.')
      })
    }
  }
  for (const n of [head.length - 2, flags.length, data.length, delays.length]) word(trailer, n)
  const bytes = binary(head, flags, data, delays, base, trailer)
  const decoded = decodeSet(bytes)
  for (const [i, f] of frames.entries()) {
    if (JSON.stringify(playback(skeleton, f)) !== JSON.stringify(decoded[i]))
      throw Error('Animation failed verification.')
  }
  return bytes
}

// Apply skeleton labels across all component models using one shared pivot.
export function pose(parts: Model[], frame: Frame) {
  const groups: number[][][] = []
  const models = parts.map((m) => ({
    ...m,
    vertices: m.vertices.map(([x, y, z], i) => {
      const p = [x * 128, -y * 128, z * 128]
      ;(groups[m.labels[i] ?? 0] ??= []).push(p)
      return p
    }),
  }))
  let pivot = [0, 0, 0]
  for (const { labels, values, type } of frame.steps) {
    const points = [...labels].flatMap((i) => groups[i] ?? [])
    if (type === 0) {
      pivot = values.map(
        (offset, k) => offset + Math.trunc(points.reduce((sum, p) => sum + p[k], 0) / (points.length || 1)),
      )
    } else if (type === 1) {
      for (const p of points) for (let k = 0; k < 3; k++) p[k] += values[k]
    } else if (type === 2) {
      for (const [i, j, k] of [
        [0, 1, 2],
        [2, 1, 0],
        [0, 2, 1],
      ]) {
        if (!values[k]) continue
        const [sin, cos] = anglePair(values[k] * 8)
        for (const p of points) {
          const a = p[i] - pivot[i],
            b = p[j] - pivot[j]
          p[i] = ((a * cos + b * sin) >> 16) + pivot[i]
          p[j] = ((b * cos - a * sin) >> 16) + pivot[j]
        }
      }
    } else if (type === 3) {
      for (const p of points)
        for (let k = 0; k < 3; k++) p[k] = Math.trunc(((p[k] - pivot[k]) * values[k]) / 128) + pivot[k]
    }
  }
  for (const m of models)
    for (const p of m.vertices) {
      p[0] /= 128
      p[1] /= -128
      p[2] /= 128
    }
  return models
}
