import type { Model } from './model.ts'
type Transform = { type: number; labels: Uint8Array; values: number[] }
export type Frame = { id: number; delay: number; steps: Transform[] }
export function decodeSet(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    end = bytes.length - 8
  let header = 2,
    flags = 2 + v.getUint16(end),
    values = flags + v.getUint16(end + 2),
    delay = values + v.getUint16(end + 4)
  let skeleton = delay + v.getUint16(end + 6)
  const count = v.getUint8(skeleton++)
  const types = bytes.subarray(skeleton, skeleton + count)
  skeleton += count
  const labels = Array.from(types, () => {
    const n = v.getUint8(skeleton++),
      start = skeleton
    skeleton += n
    return bytes.subarray(start, skeleton)
  })
  if (skeleton !== end) throw Error('Invalid animation skeleton')
  function delta() {
    if (v.getUint8(values) < 128) return v.getUint8(values++) - 64
    values += 2
    return v.getUint16(values - 2) - 49152
  }
  const frames: Frame[] = []
  for (let n = v.getUint16(0); n > 0; n--) {
    const id = v.getUint16(header),
      groups = v.getUint8(header + 2)
    header += 3
    if (groups > count) throw Error('Missing transform')
    const steps: Transform[] = []
    let last = -1
    for (let j = 0; j < groups; j++) {
      const mask = v.getUint8(flags++)
      if (!mask) continue
      const type = types[j]
      if (type !== 0)
        for (let k = j - 1; k > last; k--)
          if (types[k] === 0) {
            steps.push({ type: 0, labels: labels[k], values: [0, 0, 0] })
            break
          }
      steps.push({
        type,
        labels: labels[j],
        values: [1, 2, 4].map((bit) => (mask & bit ? delta() : type === 3 ? 128 : 0)),
      })
      last = j
    }
    frames.push({ id, delay: v.getUint8(delay++), steps })
  }
  return frames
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
        const angle = (values[k] * Math.PI) / 128,
          sin = Math.sin(angle),
          cos = Math.cos(angle)
        for (const p of points) {
          const a = p[i] - pivot[i],
            b = p[j] - pivot[j]
          p[i] = Math.floor(a * cos + b * sin) + pivot[i]
          p[j] = Math.floor(b * cos - a * sin) + pivot[j]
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
