import { Reader } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { encodeMesh, type Vector, type Triangle } from '../mesh.ts'
import { decodeModel } from '../model.ts'
import { compactTint, inspectModel, type ModelFeatures } from './model.ts'
import { distance, paletteMap, rgbOf } from './palette.ts'

type Face = Triangle & { source: number; normal: Vector; area: number; flat: boolean; alpha: number }
type Edge = { a: number; b: number; faces: Face[] }
export type ModelStyle = {
  faces: number
  colours: number
  palette: number[]
  flat: number
}

function vector(a: Vector, b: Vector): Vector {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function dot(a: Vector, b: Vector) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function normal(a: Vector, b: Vector, c: Vector): Vector {
  const u = vector(b, a),
    v = vector(c, a)
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}
function update(f: Face, v: Vector[]) {
  f.normal = normal(v[f.a], v[f.b], v[f.c])
  f.area = Math.sqrt(dot(f.normal, f.normal))
  return f.area > 0
}

// Collapse onto existing points only. Each pass touches disjoint one-ring
// neighbourhoods so all costs and topology checks are valid until the next pass.
function reduce(v: Vector[], faces: Face[], labels: Uint8Array, target: number, protect: Set<number>) {
  const fixed = new Set<number>()
  const used = new Set(faces.flatMap((f) => [f.a, f.b, f.c]))
  const counts = new Map<number, number>()
  for (const f of faces) counts.set(f.colour, (counts.get(f.colour) ?? 0) + 1)
  // Preserve small markings (eyes, trim, insignia) and recolourable details.
  // A length-only cost removes these first, well before the broad flat surfaces.
  for (const f of faces) {
    const count = counts.get(f.colour)!
    if (count <= Math.max(2, faces.length * 0.012) || (protect.has(f.colour) && count < faces.length * 0.1)) {
      fixed.add(f.a)
      fixed.add(f.b)
      fixed.add(f.c)
    }
  }
  for (let axis = 0; axis < 3; axis++) {
    let min = Infinity,
      max = -Infinity,
      lo = 0,
      hi = 0
    for (const i of used) {
      const x = v[i][axis]
      if (x < min) {
        min = x
        lo = i
      }
      if (x > max) {
        max = x
        hi = i
      }
    }
    fixed.add(lo)
    fixed.add(hi)
  }
  for (let pass = 0; pass < 48 && faces.length > target; pass++) {
    const edges = new Map<number, Edge>()
    const local: Face[][] = Array.from({ length: v.length }, () => [])
    const boundary = new Set<number>()
    const crease = new Map<number, number>()
    const bends = new Float32Array(v.length)
    function corner(a: number, b: number) {
      const other = crease.get(a)
      if (other === undefined) crease.set(a, b)
      else {
        const u = vector(v[other], v[a]),
          w = vector(v[b], v[a])
        if (dot(u, w) > -0.96 * Math.sqrt(dot(u, u) * dot(w, w))) fixed.add(a)
      }
    }
    function insert(a: number, b: number, f: Face) {
      local[a].push(f)
      const key = Math.min(a, b) * v.length + Math.max(a, b)
      const edge = edges.get(key)
      if (edge) edge.faces.push(f)
      else edges.set(key, { a, b, faces: [f] })
    }
    for (const f of faces) {
      insert(f.a, f.b, f)
      insert(f.b, f.c, f)
      insert(f.c, f.a, f)
    }
    for (const { a, b, faces: pair } of edges.values()) {
      if (pair.length === 1) {
        boundary.add(a)
        boundary.add(b)
      } else if (pair.length > 2) {
        fixed.add(a)
        fixed.add(b)
      } else {
        const [p, q] = pair
        const bend = 1 - dot(p.normal, q.normal) / (p.area * q.area)
        // Preserve intersecting creases and slide other points only along
        // their crease. Collapsing across a narrow bar can close a gap.
        if (bend > 0.5 && faces.length <= 4096) {
          corner(a, b)
          corner(b, a)
        }
        const contrast = p.colour === q.colour ? 0 : distance(rgbOf(p.colour), rgbOf(q.colour))
        if (contrast > 6 * 85 ** 2 && faces.length <= 4096) {
          fixed.add(a)
          fixed.add(b)
        }
        const cost = bend * 18 + Math.min(30, contrast / 1024) + (p.alpha !== q.alpha ? 30 : 0)
        bends[a] = Math.max(bends[a], cost)
        bends[b] = Math.max(bends[b], cost)
      }
    }
    const options: { edge: Edge; from: number; to: number; cost: number }[] = []
    function offer(edge: Edge, from: number, to: number, length: number) {
      if (fixed.has(from) || labels[from] !== labels[to] || local[from].length > 64 || local[to].length > 64)
        return
      if (boundary.has(from) && edge.faces.length !== 1) return
      const line = crease.get(from)
      if (line !== undefined && line !== to) {
        const u = vector(v[line], v[from]),
          w = vector(v[to], v[from])
        if (dot(u, w) ** 2 < 0.92 * dot(u, u) * length) return
      }
      const cost = length * (1 + bends[from] + (boundary.has(from) ? 8 : 0))
      options.push({ edge, from, to, cost })
    }
    for (const edge of edges.values()) {
      const { a, b } = edge
      const d = vector(v[a], v[b]),
        length = dot(d, d)
      offer(edge, a, b, length)
      offer(edge, b, a, length)
    }
    options.sort((a, b) => a.cost - b.cost || a.from - b.from || a.to - b.to)
    const locked = new Set<number>()
    const deleted = new Set<Face>()
    for (const { edge, from, to } of options) {
      if (locked.has(from) || locked.has(to)) continue
      const count = edge.faces.length
      if (faces.length - deleted.size - count < target) continue
      // The link condition prevents joining separate surfaces or sealing a hole.
      const around = new Set(local[from].flatMap((f) => [f.a, f.b, f.c]))
      around.delete(from)
      around.delete(to)
      const neighbours = new Set(local[to].flatMap((f) => [f.a, f.b, f.c]))
      let shared = 0
      for (const n of around) if (neighbours.has(n)) shared++
      if (shared !== count || local[from].length + local[to].length <= count * 2) continue
      const replace = (i: number) => (i === from ? to : i)
      const movement = vector(v[from], v[to])
      const length = dot(movement, movement)
      const safe = local[from].every((f) => {
        if (edge.faces.includes(f)) return true
        // Never flatten an existing corner into its opposite wall. Thin
        // posts, crossed planes and box-shaped scenery are especially prone.
        if (faces.length <= 4096 && dot(movement, f.normal) ** 2 > length * f.area ** 2 * 0.75) return false
        const n = normal(v[replace(f.a)], v[replace(f.b)], v[replace(f.c)])
        return dot(n, f.normal) > 0.78 * f.area * Math.sqrt(dot(n, n))
      })
      if (!safe) continue
      for (const n of around) locked.add(n)
      for (const n of neighbours) locked.add(n)
      for (const f of edge.faces) deleted.add(f)
      for (const f of local[from]) {
        if (deleted.has(f)) continue
        f.a = replace(f.a)
        f.b = replace(f.b)
        f.c = replace(f.c)
        update(f, v)
      }
      if (faces.length - deleted.size <= target) break
    }
    if (!deleted.size) break
    faces = faces.filter((f) => !deleted.has(f))
  }
  return faces
}

// Keep classic labels when the source supplies both systems. Skin weights
// cannot be interpolated in OB2. Reject ties or weak bindings without a
// majority rather than attaching the joint to an arbitrary bone.
function vertexLabels(embedded: Uint8Array, n: number, weights?: Buffer) {
  if (!weights) return embedded
  const r = new Reader(weights)
  const labels = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const count = r.u8()
    let total = 0,
      largest = 0
    for (let j = 0; j < count; j++) {
      const id = r.u8(),
        weight = r.u8()
      total += weight
      if (weight > largest) {
        largest = weight
        labels[i] = id
      }
    }
    check(count && total >= 255 - count - 1 && total <= 255 + count, 'Invalid vertex weights')
    check(embedded.length || largest * 2 > total, 'No dominant bone for vertex ' + i)
  }
  r.end()
  return embedded.length ? embedded : labels
}

// The editable mesh encoder handles the delta streams. Reinsert the original
// per-face streams in survivor order, including transparency animation groups.
function encode(source: Buffer, vertices: Vector[], faces: Face[], labels?: number[]) {
  const h = source.subarray(-18)
  const n = h.readUInt16BE(),
    f = h.readUInt16BE(2)
  const priority = h[6]
  const plain = Buffer.from(
    encodeMesh({ vertices, faces, priority: priority === 255 ? 0 : priority }, undefined, labels),
  )
  const out = plain.subarray(-18)
  const split = vertices.length + faces.length
  const info = faces.some((f) => f.flat)
  out[5] = Number(info)
  out[6] = priority
  out[7] = h[7]
  out[8] = h[8]
  const perFace = (offset: number) => Buffer.from(faces.map((f) => source[offset + f.source]))
  const groups = n + f + (priority === 255 ? f : 0)
  return Buffer.concat([
    plain.subarray(0, split),
    ...(priority === 255 ? [perFace(n + f)] : []),
    ...(h[8] ? [perFace(groups)] : []),
    ...(info ? [Buffer.from(faces.map((f) => Number(f.flat)))] : []),
    plain.subarray(split, split + (labels?.length ?? 0)),
    ...(h[7] ? [Buffer.from(faces.map((f) => f.alpha))] : []),
    plain.subarray(split + (labels?.length ?? 0)),
  ])
}

export function fitModel(
  data: Buffer,
  features: ModelFeatures,
  style: ModelStyle,
  protect: Set<number>,
  material: (id: number) => number,
  trackMaterials = false,
) {
  const mesh = decodeModel(data)
  const labels = vertexLabels(mesh.labels, mesh.vertices.length, features.weights)
  const vertices = mesh.vertices.map((v) => v.map((x) => Math.round(x * 128)) as Vector)
  const colours = new Map<number, number>(),
    materials = new Map<number, number>()
  let faces: Face[] = []
  const notes: string[] = []
  for (const [i, original] of mesh.faces.entries()) {
    const f: Face = { ...original, source: i, normal: [0, 0, 0], area: 0, flat: !!original.flat }
    if (!update(f, vertices) || features.shading?.[i] === 2) continue
    const id = features.materials
      ? features.materials.readUInt16BE(i * 2) - 1
      : original.texture >= 0
        ? original.colour
        : -1
    if (id >= 0) {
      if (!materials.has(id)) materials.set(id, material(id))
      const average = materials.get(id)!
      const tint =
        features.tints?.readUInt16BE(i * 2) ?? (original.texture >= 0 ? compactTint : original.colour)
      // The same material can be both dark armour and gold trim. Its average
      // modulates the per-face colour instead of replacing the subject's paint.
      if (protect.has(tint)) f.colour = tint
      else if (tint === 127 || tint === 65535) f.colour = average
      else {
        const light = (tint & 127) * (0.7 + (average & 127) / 320)
        const hue = tint & 0x380 || !(average & 0x380) ? tint : average
        f.colour = (hue & ~127) | Math.min(127, Math.round(light))
      }
    }
    if (features.shading?.[i] === 3) f.flat = true
    colours.set(f.colour, (colours.get(f.colour) ?? 0) + 1)
    faces.push(f)
  }
  check(faces.length, 'No visible faces after rounding to client units')
  if (faces.length < mesh.faces.length)
    notes.push(mesh.faces.length - faces.length + ' hidden or collapsed faces removed')
  if (materials.size)
    notes.push(
      materials.size + (materials.size === 1 ? ' material' : ' materials') + ' baked into face colours',
    )
  if (features.weights)
    notes.push(
      mesh.labels.length ? 'Kept the classic vertex labels' : 'Bound each vertex to its dominant bone',
    )
  const budget = Math.max(style.colours, Math.min(8, colours.size), Math.ceil(Math.sqrt(colours.size)))
  const palette = paletteMap(colours, budget, style.palette, true, protect)
  for (const f of faces) f.colour = palette.get(f.colour)!
  const target = Math.min(4096, Math.max(4, style.faces))
  faces = reduce(vertices, faces, labels, target, protect)
  const keep = new Set(faces.flatMap((f) => [f.a, f.b, f.c]))
  // Retain unattached vertices used as animation pivots.
  if (labels.length) {
    const attached = new Set(mesh.faces.flatMap((f) => [f.a, f.b, f.c]))
    for (let i = 0; i < labels.length; i++) if (!attached.has(i)) keep.add(i)
  }
  const order = [...keep].sort((a, b) => a - b)
  check(
    order.length <= 4096 && faces.length <= 4096,
    'Cannot reduce this model within client limits without damaging its shape or rig',
  )
  const indices = new Map(order.map((v, i) => [v, i]))
  for (const f of faces) {
    f.a = indices.get(f.a)!
    f.b = indices.get(f.b)!
    f.c = indices.get(f.c)!
    if (style.flat >= 0.75) f.flat = true
    else if (style.flat <= 0.05 && features.shading?.[f.source] !== 3) f.flat = false
  }
  const bytes = encode(
    data,
    order.map((i) => vertices[i]),
    faces,
    labels.length ? order.map((i) => labels[i]) : undefined,
  )
  inspectModel(bytes)
  const paints = new Set(faces.map((f) => f.colour)).size
  notes.unshift(
    mesh.faces.length +
      ' → ' +
      faces.length +
      (faces.length === 1 ? ' face · ' : ' faces · ') +
      colours.size +
      ' → ' +
      paints +
      (paints === 1 ? ' colour' : ' colours'),
  )
  if (faces.length > target * 1.25) notes.push('Kept extra detail to preserve shape and rig')
  if (paints > style.colours) notes.push('Kept extra colours to preserve markings and definition colours')
  // A definition may switch a material on just this instance. Keep the
  // surviving face IDs when needed so the switch follows edge collapses.
  const faceMaterials =
    trackMaterials && materials.size
      ? Uint32Array.from(faces, ({ source }) => {
          const face = mesh.faces[source]
          const id = features.materials?.readUInt16BE(2 * source) ?? (face.texture >= 0 ? face.colour + 1 : 0)
          const tint =
            features.tints?.readUInt16BE(2 * source) ?? (face.texture >= 0 ? compactTint : face.colour)
          return id ? (id << 16) | tint : 0
        })
      : undefined
  return { bytes, notes, faceMaterials }
}
