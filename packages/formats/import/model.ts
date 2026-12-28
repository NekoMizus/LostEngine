import { hash } from 'node:crypto'
import { decodeModel } from '../model.ts'
import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'

export function word(n: number) {
  check(n >= 0 && n <= 65535, 'Word out of range')
  return Buffer.of(n >> 8, n)
}
function quarter(axis: Buffer, preview: (reason: string) => void) {
  const r = new R(axis),
    out: number[] = []
  while (r.pos < axis.length) {
    const n = axis[r.pos] < 128 ? r.u8() - 64 : r.u16() - 49152
    if (n % 4) preview('Sub-unit HD coordinates')
    const q = Math.round(n / 4)
    if (q >= -64 && q < 64) out.push(q + 64)
    else out.push((q + 49152) >> 8, q & 255)
  }
  return Buffer.from(out)
}
// Preserve even the streams omitted by the editor preview (priorities and face groups).
export function ob2(data: Buffer, profile: string): { bytes: Buffer; error?: string } {
  let error: string | undefined
  function preview(reason: string) {
    error ??= reason + ' · Geometry preview only'
  }
  const result = (bytes: Buffer) => ({ bytes, error })
  if (profile === '468' || (profile === '500' && data.at(-2) !== 255)) return result(data)
  const type = data.at(-1)
  check(data.at(-2) === 255 && (type === 255 || type === 254 || type === 253), 'Unknown model footer')
  const start = data.length - (type === 253 ? 26 : 23),
    footer = data.subarray(start),
    h = new R(footer)
  const vertices = h.u16(),
    faces = h.u16(),
    textures = h.u8(),
    flags = h.u8(),
    priority = h.u8(),
    alpha = h.u8(),
    faceGroups = h.u8()
  const materials = type === 254 ? 0 : h.u8(),
    labels = h.u8(),
    bones = type === 255 ? 0 : h.u8()
  const x = h.u16(),
    y = h.u16(),
    z = h.u16(),
    indices = h.u16(),
    uv = type === 254 ? 0 : h.u16(),
    labelBytes = type === 255 ? vertices * labels : h.u16()
  check(start >= 0 && vertices <= 4096 && faces <= 4096, 'Geometry buffer limit')
  check(
    [alpha, faceGroups, materials, labels, bones].every((n) => n <= 1),
    'Invalid model flags',
  )
  check(labelBytes >= vertices * labels, 'Truncated vertex labels')
  if (bones || labelBytes !== vertices * labels) preview('Weighted skeleton')
  check(!(flags & ~15), 'Unknown model flags')
  if (flags & 6) preview('Particle or billboard data')
  if (type === 254) {
    check(flags <= 1, 'Unknown compact flags')
    const offset = vertices + faces * (1 + Number(priority === 255) + faceGroups + flags)
    return result(
      Buffer.concat([
        data.subarray(0, offset + vertices * labels),
        data.subarray(offset + labelBytes, start),
        footer.subarray(0, 10),
        footer.subarray(11, 19),
      ]),
    )
  }
  const version = flags & 8 ? data[start - 1] : 0
  const body = new R(data.subarray(0, start - (flags & 8 ? 1 : 0)))
  const types = body.bytes(textures)
  check(
    types.every((t) => t < 4),
    'Unknown texture projection',
  )
  const v = body.bytes(vertices)
  const shading = body.bytes((flags & 1) * faces)
  if (!shading.every((t) => t < 2)) preview('Nonlegacy face type')
  const order = body.bytes(faces),
    prio = body.bytes(priority === 255 ? faces : 0),
    fg = body.bytes(faceGroups * faces),
    vg = body.bytes(labelBytes).subarray(0, vertices * labels),
    opacity = body.bytes(alpha * faces),
    idx = body.bytes(indices),
    ids = body.bytes(faces * 2 * materials),
    axes = new R(body.bytes(uv)),
    colours = Buffer.from(body.bytes(faces * 2))
  const coords = [x, y, z].map((n) => body.bytes(n)).map((b) => (version >= 13 ? quarter(b, preview) : b))
  const simple = types.filter((t) => !t).length
  const planes = body.bytes(simple * 6)
  if (simple !== textures) preview('Procedural texture mapping')
  else if (!(flags & 6)) {
    // Newer records can carry a particle emitter after the texture axes.
    if (body.pos < body.data.length && body.u8() !== 0) preview('Extended model metadata')
    if (!error) body.end()
  }
  const info = Buffer.alloc(faces)
  for (let i = 0; i < shading.length; i++) info[i] = shading[i] & 1
  function pack(triangles: Buffer[]) {
    return Buffer.concat([
      v,
      order,
      prio,
      fg,
      ...(info.some(Boolean) ? [info] : []),
      vg,
      opacity,
      idx,
      colours,
      ...triangles,
      ...coords,
      word(vertices),
      word(faces),
      Buffer.of(triangles.length, Number(info.some(Boolean)), priority, alpha, faceGroups, labels),
      ...coords.map((b) => word(b.length)),
      word(indices),
    ])
  }
  // OB2 stores the texture ID in the colour slot and a six-bit triangle
  // index in the face flags. An implicit JS5 axis uses the face vertices.
  if (!materials || simple !== textures) return result(pack([]))
  let mesh: ReturnType<typeof decodeModel> | undefined
  const triangles: Buffer[] = [],
    lookup = new Map<number, number>()
  const remap: { face: number; texture: number; axis: number }[] = []
  for (let i = 0; i < faces; i++) {
    const texture = ids.readUInt16BE(2 * i) - 1
    if (texture < 0) continue
    const axis = textures ? axes.u8() - 1 : -1
    check(axis < textures, 'Invalid texture projection')
    const id = axis < 0 ? textures + i : axis
    if (!lookup.has(id)) {
      lookup.set(id, triangles.length)
      if (axis < 0) {
        mesh ??= decodeModel(pack([]))
        const { a, b, c } = mesh.faces[i]
        triangles.push(Buffer.concat([word(a), word(b), word(c)]))
      } else triangles.push(planes.subarray(axis * 6, axis * 6 + 6))
    }
    remap.push({ face: i, texture, axis: lookup.get(id)! })
  }
  axes.end()
  if (triangles.length > 64) {
    preview('More than 64 texture axes')
    return result(pack([]))
  }
  for (const { face, texture, axis } of remap) {
    info[face] |= 2 | (axis << 2)
    colours.writeUInt16BE(texture, face * 2)
  }
  return result(pack(triangles))
}
export function inspectModel(b: Buffer) {
  check(b.length >= 18 && b.length <= 1048576, 'Invalid OB2 size')
  const h = b.subarray(-18)
  const capacity = 4096
  check(h.readUInt16BE() <= capacity && h.readUInt16BE(2) <= capacity, 'Geometry buffer limit')
  check(
    [5, 7, 8, 9].every((i) => h[i] <= 1),
    'Invalid stream flags',
  )
  const m = decodeModel(b)
  // Invisible scenery includes 18-byte blanks and vertex-only models.
  check(
    (b.length === 18 && !m.vertices.length && !m.faces.length) || m.vertices.length > 0,
    'Invalid empty model',
  )
  const geometry = Buffer.alloc((m.vertices.length + m.faces.length) * 12)
  let p = 0
  for (const v of m.vertices) for (const n of v) p = geometry.writeInt32BE(n * 128, p)
  const materials = new Set<number>()
  for (const f of m.faces) {
    for (const n of [f.a, f.b, f.c]) p = geometry.writeInt32BE(n, p)
    if (f.texture >= 0) {
      check(
        m.axes[f.texture]?.every((n) => n < m.vertices.length),
        'Invalid texture triangle',
      )
      materials.add(f.colour)
    }
  }
  const colours =
    b.length -
    18 -
    h[4] * 6 -
    h.readUInt16BE(10) -
    h.readUInt16BE(12) -
    h.readUInt16BE(14) -
    2 * m.faces.length
  const offsets = m.faces.flatMap((f, i) => (f.texture < 0 ? [] : [colours + i * 2]))
  return {
    offsets,
    geometry: hash('sha256', geometry),
    vertices: m.vertices.length,
    faces: m.faces.length,
    materials: [...materials],
  }
}

export function remapModel(bytes: Buffer, offsets: number[], texture: (id: number) => number) {
  if (!offsets.length) return bytes
  const out = Buffer.from(bytes)
  for (const i of offsets) out.writeUInt16BE(texture(bytes.readUInt16BE(i)), i)
  return out
}
