import type { Model } from './model.ts'
import { anglePair, assetLimit, binary, integer, smart, word } from './legacy.ts'

type Bone = { type: number; labels: Uint8Array }
type Transform = Bone & { group?: number; values: number[] }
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

export function playback(skeleton: Bone[], frame: Keyframe) {
  const steps: Required<Transform>[] = []
  let last = -1
  for (const [j, mask] of frame.masks.entries()) {
    if (!mask) continue
    if (skeleton[j].type !== 0)
      for (let k = j - 1; k > last; k--)
        if (skeleton[k].type === 0) {
          steps.push({ ...skeleton[k], group: k, values: [0, 0, 0] })
          break
        }
    steps.push({ ...skeleton[j], group: j, values: frame.values[j] })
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

// Revision 289 combines multipart meshes by visiting faces then texture axes.
// Coincident points share the first label encountered, including for pivot sums.
export function bindVertices(parts: Model[], draft?: (number | null)[]) {
  if (draft && draft.length !== parts[0]?.vertices.length) throw Error('Expected one label per vertex.')
  if (draft)
    for (const [i, id] of draft.entries()) if (id !== null) integer(id, 0, 255, 'Vertex ' + i + ' label')
  const positions: number[][] = [],
    labels: (number | null)[] = []
  const shared = parts.length > 1 ? new Map<string, number>() : undefined
  const indices = parts.map((model, part) => {
    const ids: number[] = Array(model.vertices.length).fill(-1)
    function bind(i: number) {
      if (ids[i] !== -1) return
      const vertex = model.vertices[i]
      const key = shared ? vertex.join(',') : ''
      let id = shared?.get(key)
      if (id === undefined) {
        id = positions.length
        positions.push(vertex)
        labels.push(part === 0 && draft ? draft[i] : (model.labels[i] ?? 0))
        shared?.set(key, id)
      }
      ids[i] = id
    }
    if (!shared || !model.faces.length) model.vertices.forEach((_, i) => bind(i))
    else {
      for (const { a, b, c } of model.faces) {
        bind(a)
        bind(b)
        bind(c)
      }
      for (const axis of model.axes) for (const i of axis) bind(i)
    }
    return ids
  })
  return { positions, labels, indices }
}

// Apply skeleton labels across all component models using one shared pivot.
// Only the first part can have a draft. A cleared vertex takes no part in
// transforms or pivots, even when label zero is a member of the group.
export function pose(
  parts: Model[],
  frame: Frame,
  draft?: (number | null)[],
  onPivot?: (group: number, packed: number[]) => void,
) {
  const bound = bindVertices(parts, draft)
  const groups: number[][][] = []
  const vertices = bound.positions.map(([x, y, z], i) => {
    const p = [x * 128, -y * 128, z * 128]
    const label = bound.labels[i]
    if (label !== null) (groups[label] ??= []).push(p)
    return p
  })
  let pivot = [0, 0, 0]
  for (const { labels, values, type, group } of frame.steps) {
    const points = [...labels].flatMap((i) => groups[i] ?? [])
    if (type === 0) {
      pivot = values.map(
        (offset, k) => offset + Math.trunc(points.reduce((sum, p) => sum + p[k], 0) / (points.length || 1)),
      )
      if (group !== undefined) onPivot?.(group, pivot.slice())
    } else if (type === 1) {
      for (const p of points) for (let k = 0; k < 3; k++) p[k] += values[k]
    } else if (type === 2) {
      for (const [i, j, k] of [
        [0, 1, 2],
        [2, 1, 0],
        [0, 2, 1],
      ]) {
        if (!values[k]) continue
        // Only an unconverted preview can carry fractional angles. Looking
        // those up in the client's integer table would erase fine turns.
        if (!Number.isInteger(values[k])) {
          const radians = (values[k] * Math.PI) / 128,
            sin = Math.sin(radians),
            cos = Math.cos(radians)
          for (const p of points) {
            const a = p[i] - pivot[i],
              b = p[j] - pivot[j]
            p[i] = a * cos + b * sin + pivot[i]
            p[j] = b * cos - a * sin + pivot[j]
          }
          continue
        }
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
  for (const p of vertices) {
    p[0] /= 128
    p[1] /= -128
    p[2] /= 128
  }
  return parts.map((model, part) => ({
    ...model,
    vertices: bound.indices[part].map((id, i) => (id < 0 ? model.vertices[i].slice() : vertices[id])),
  }))
}
