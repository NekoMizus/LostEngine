export type Model = {
  labels: Uint8Array
  vertices: number[][]
  faces: { a: number; b: number; c: number; colour: number; texture: number; alpha: number; flat?: boolean }[]
  axes: number[][]
}
// Legacy OB2 uses a directory at the end, signed smart deltas, and triangle strips.
export function decodeModel(data: Uint8Array, fractions?: Uint8Array): Model {
  const view = new DataView(data.buffer, data.byteOffset, data.length)
  const start = data.length - 18
  const n = view.getUint16(start),
    f = view.getUint16(start + 2),
    t = data[start + 4]
  const [types, priority, alpha, labels, groups] = data.subarray(start + 5, start + 10)
  let pos = 0
  function take(len: number) {
    const offset = pos
    pos += len
    return offset
  }
  const flags = take(n),
    orders = take(f)
  take((priority === 255 ? f : 0) + labels * f)
  const info = take(types * f)
  const groupStart = take(groups * n)
  const opacity = take(alpha * f)
  function deltas(len: number) {
    let offset = take(len)
    const limit = pos
    return () => {
      const wide = data[offset] >= 128
      const value = wide ? view.getUint16(offset) - 49152 : data[offset] - 64
      offset += wide ? 2 : 1
      if (offset > limit) throw Error('Invalid model delta')
      return value
    }
  }
  const index = deltas(view.getUint16(start + 16))
  const colours = take(f * 2),
    textures = take(t * 6)
  const dx = deltas(view.getUint16(start + 10)),
    dy = deltas(view.getUint16(start + 12)),
    dz = deltas(view.getUint16(start + 14))
  if (pos !== start) throw Error('Unsupported model format')
  const vertices: number[][] = [],
    faces: Model['faces'] = [],
    axes: number[][] = []
  let x = 0,
    y = 0,
    z = 0
  for (let i = 0; i < n; i++) {
    const bits = data[flags + i]
    if (bits & 1) x += dx()
    if (bits & 2) y += dy()
    if (bits & 4) z += dz()
    if (fractions) {
      // The import viewer keeps the original HD quarter units separately.
      const sub = (shift: number) => (((fractions[i] >> shift) + 2) & 3) - 2
      vertices.push([(x * 4 + sub(0)) / 512, -(y * 4 + sub(2)) / 512, (z * 4 + sub(4)) / 512])
    } else vertices.push([x / 128, -y / 128, z / 128])
  }
  let a = 0,
    b = 0,
    c = 0
  for (let i = 0; i < f; i++) {
    switch (data[orders + i]) {
      case 1:
        a = c + index()
        b = a + index()
        c = b + index()
        break
      case 2:
        b = c
        c += index()
        break
      case 3:
        a = c
        c += index()
        break
      case 4:
        ;[a, b] = [b, a]
        c += index()
        break
      default:
        throw Error('Unknown face type')
    }
    if (Math.min(a, b, c) < 0 || Math.max(a, b, c) >= n) throw Error('Invalid face index')
    const type = types ? data[info + i] : 0
    faces.push({
      a,
      b,
      c,
      colour: view.getUint16(colours + 2 * i),
      texture: type & 2 ? type >> 2 : -1,
      flat: !!(type & 1),
      alpha: alpha ? data[opacity + i] : 0,
    })
  }
  for (let i = 0; i < t; i++) axes.push([0, 2, 4].map((j) => view.getUint16(textures + 6 * i + j)))
  return { vertices, faces, axes, labels: data.subarray(groupStart, groupStart + groups * n) }
}
