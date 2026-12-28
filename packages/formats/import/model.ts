import { hash } from 'node:crypto'
import { decodeModel } from '../model.ts'
import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { smart } from '../legacy.ts'
import type { SourcePaint } from './config.ts'

// Only present for a recognized layout which needs an explicit lossy conversion.
// A preview without texture axes still needs the original material for every face.
export type ModelFeatures = {
  reasons: string[]
  materials?: Buffer
  tints?: Buffer
  weights?: Buffer
  shading?: Buffer
  fractions?: Buffer
}

// Compact textured faces store the texture ID in the colour slot. JS5
// supplies a neutral tint when splitting it into colour and texture streams.
export const compactTint = 127

export function word(n: number) {
  check(n >= 0 && n <= 65535, 'Word out of range')
  return Buffer.of(n >> 8, n)
}
function quarter(axis: Buffer, flags: Buffer, dim: number, fractions: Buffer) {
  const r = new R(axis),
    out: number[] = []
  let absolute = 0,
    previous = 0
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] & (1 << dim)) {
      // Rounding each delta independently would accumulate drift along the mesh.
      absolute += axis[r.pos] < 128 ? r.u8() - 64 : r.u16() - 49152
      const position = Math.round(absolute / 4)
      smart(out, position - previous, 'Coordinate')
      previous = position
    }
    // The exact residual is in [-2, 1]. Two bits per axis are enough for
    // an unrounded source preview even when several vertices coincide.
    fractions[i] |= (absolute & 3) << (dim * 2)
  }
  r.end()
  return Buffer.from(out)
}
// Preserve even the streams omitted by the editor preview (priorities and face groups).
export function ob2(
  data: Buffer,
  profile: string,
): { bytes: Buffer; error?: string; features?: ModelFeatures; faceMaterials?: Uint32Array } {
  const features: ModelFeatures = { reasons: [] }
  function preview(reason: string) {
    if (!features.reasons.includes(reason)) features.reasons.push(reason)
  }
  const result = (bytes: Buffer) =>
    features.reasons.length
      ? { bytes, error: features.reasons.join(' · ') + ' · Geometry preview only', features }
      : { bytes }
  if (profile === '468' || (profile === '500' && data.at(-2) !== 255)) {
    const h = data.subarray(-18)
    if (h.length === 18 && (h.readUInt16BE() > 4096 || h.readUInt16BE(2) > 4096))
      preview('Geometry exceeds client buffers')
    return result(data)
  }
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
  check(start >= 0 && vertices <= 12288 && faces <= 12288, 'Geometry buffer limit')
  if (vertices > 4096 || faces > 4096) preview('Geometry exceeds client buffers')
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
    if (bones || labelBytes !== vertices * labels)
      features.weights = Buffer.from(data.subarray(offset + vertices * labels, offset + labelBytes))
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
  check(version <= 15, 'Unknown HD model version')
  const body = new R(data.subarray(0, start - (flags & 8 ? 1 : 0)))
  const types = body.bytes(textures)
  check(
    types.every((t) => t < 4),
    'Unknown texture projection',
  )
  const v = body.bytes(vertices)
  const shading = body.bytes((flags & 1) * faces)
  if (!shading.every((t) => t < 2)) {
    check(
      shading.every((t) => t <= 3),
      'Unknown face type',
    )
    preview('Nonlegacy face type')
    features.shading = Buffer.from(shading)
  }
  const order = body.bytes(faces),
    prio = body.bytes(priority === 255 ? faces : 0),
    fg = body.bytes(faceGroups * faces),
    groups = body.bytes(labelBytes),
    vg = groups.subarray(0, vertices * labels),
    opacity = body.bytes(alpha * faces),
    idx = body.bytes(indices),
    ids = body.bytes(faces * 2 * materials),
    axes = new R(body.bytes(uv)),
    colours = Buffer.from(body.bytes(faces * 2))
  const fractions = version >= 13 ? Buffer.alloc(vertices) : undefined
  const coords = [x, y, z]
    .map((n) => body.bytes(n))
    .map((b, i) => (fractions ? quarter(b, v, i, fractions) : b))
  if (fractions?.some(Boolean)) {
    preview('Sub-unit HD coordinates')
    features.fractions = fractions
  }
  const simple = types.filter((t) => !t).length
  const planes = body.bytes(simple * 6)
  if (bones || labelBytes !== vertices * labels) features.weights = Buffer.from(groups.subarray(vg.length))
  if (simple !== textures) {
    preview('Procedural texture mapping')
    const stride = profile === 'os217' ? 17 : version >= 15 ? 18 : version === 14 ? 16 : 15
    body.bytes((textures - simple) * stride + types.filter((t) => t === 2).length * 2)
  }
  // Check even the streams that have no equivalent in the target client.
  if (flags & 2) {
    body.bytes(body.u8() * 4)
    body.bytes(body.u8() * 4)
  }
  if (flags & 4) body.bytes(body.u8() * 6)
  if (!(flags & 6) && body.pos < body.data.length && body.u8() !== 0) {
    body.bytes(10)
    preview('Extended model metadata')
  }
  body.end()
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
  if (!materials) {
    axes.end()
    return result(pack([]))
  }
  let mesh: ReturnType<typeof decodeModel> | undefined
  const triangles: Buffer[] = [],
    lookup = new Map<number, number>()
  const remap: { face: number; texture: number; axis: number }[] = []
  for (let i = 0; i < faces; i++) {
    const texture = ids.readUInt16BE(2 * i) - 1
    if (texture < 0) continue
    const axis = textures ? axes.u8() - 1 : -1
    check(axis < textures, 'Invalid texture projection')
    if (simple !== textures) continue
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
  if (triangles.length > 64) preview('More than 64 texture axes')
  if (features.reasons.length) features.materials = Buffer.from(ids)
  if (simple !== textures || triangles.length > 64) return result(pack([]))
  if (features.reasons.length) features.tints = Buffer.from(colours)
  // Classic textured faces use the paint slot for the texture ID. Preserve
  // the tint in case a later definition removes that texture entirely.
  const faceMaterials = remap.length ? new Uint32Array(faces) : undefined
  for (const { face, texture, axis } of remap) {
    faceMaterials![face] = ((texture + 1) << 16) | colours.readUInt16BE(2 * face)
    info[face] |= 2 | (axis << 2)
    colours.writeUInt16BE(texture, face * 2)
  }
  return { ...result(pack(triangles)), faceMaterials }
}
export function inspectModel(b: Buffer, preview = false) {
  check(b.length >= 18 && b.length <= 1048576, 'Invalid OB2 size')
  const h = b.subarray(-18)
  const capacity = preview ? 12288 : 4096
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
    colours,
    offsets,
    geometry: hash('sha256', geometry),
    vertices: m.vertices.length,
    faces: m.faces.length,
    materials: [...materials],
  }
}

export function usesMaterial(
  info: ReturnType<typeof inspectModel>,
  features: ModelFeatures | undefined,
  textures: Map<number, number>,
) {
  if (info.materials.some((id) => textures.has(id))) return true
  const ids = features?.materials
  if (ids) for (let i = 0; i < ids.length; i += 2) if (textures.has(ids.readUInt16BE(i) - 1)) return true
  return false
}

export function usesColour(
  bytes: Buffer,
  info: ReturnType<typeof inspectModel>,
  features: ModelFeatures | undefined,
  colours: Set<number>,
) {
  if (!colours.size) return false
  const tints = features?.tints
  const textures = new Set(info.offsets)
  for (let i = 0; i < info.faces; i++) {
    const p = info.colours + 2 * i
    if (!tints && textures.has(p)) continue
    if (colours.has(tints?.readUInt16BE(i * 2) ?? bytes.readUInt16BE(p))) return true
  }
  return false
}

// Texture IDs occupy the colour stream on textured faces. A reduced mesh
// instead carries its old material IDs separately, just for this review.
export function paintModel(
  bytes: Buffer,
  info: ReturnType<typeof inspectModel>,
  paint: SourcePaint & { averages?: Map<number, number> },
  faceMaterials?: Uint32Array,
) {
  const out = Buffer.from(bytes)
  const textures = new Set(info.offsets)
  const h = bytes.subarray(-18)
  const flags = info.vertices + info.faces * (1 + Number(h[6] === 255) + h[8])
  for (let i = 0; i < info.faces; i++) {
    const p = info.colours + 2 * i
    let colour = bytes.readUInt16BE(p)
    const packed = faceMaterials?.[i] ?? 0
    const textured = textures.has(p)
    const id = textured ? colour : (packed >>> 16) - 1
    const replacement = paint.textures?.get(id)
    if (replacement === 65535) {
      if (textured) out[flags + i] &= 1
      colour = packed ? packed & 65535 : compactTint
    } else if (textured) {
      out.writeUInt16BE(replacement ?? colour, p)
      continue
    } else {
      const average = paint.averages?.get(id)
      if (average !== undefined && !paint.pairs.some(([s]) => s === colour)) {
        out.writeUInt16BE(average, p)
        continue
      }
    }
    for (const [source, value] of paint.pairs) if (colour === source) colour = value
    out.writeUInt16BE(colour, p)
  }
  return out
}

export function remapModel(bytes: Buffer, offsets: number[], texture: (id: number) => number) {
  if (!offsets.length) return bytes
  const out = Buffer.from(bytes)
  for (const i of offsets) out.writeUInt16BE(texture(bytes.readUInt16BE(i)), i)
  return out
}
