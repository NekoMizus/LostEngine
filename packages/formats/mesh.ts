import { decodeModel } from './model.ts'
import { assetLimit, binary, integer, smart, word } from './legacy.ts'

export type Vector = [number, number, number]
export type Triangle = { a: number; b: number; c: number; colour: number }
// Integer display coordinates. The packed Y axis points down, the viewport negates Z.
export type Mesh = { vertices: Vector[]; faces: Triangle[]; priority: number }
export type ObjOptions = {
  up: 'Y' | 'Z'
  scale: number
  ground: boolean
  reverse: boolean
  colour: number
}
export const objDefaults: ObjOptions = { up: 'Y', scale: 128, ground: true, reverse: false, colour: 5917 }

// Revision 289 projects into fixed-size vertex and face buffers.
const limit = 4096

function triangle([x, y, z]: Vector, b: Vector, c: Vector, where: string) {
  const u = b[0] - x,
    v = b[1] - y,
    w = b[2] - z
  const i = c[0] - x,
    j = c[1] - y,
    k = c[2] - z
  if (u * j === v * i && u * k === w * i && v * k === w * j)
    throw Error(where + ' · Collapsed triangle. Check the vertices or increase the scale.')
}

export function parseObj(text: string, options: ObjOptions = objDefaults): Mesh {
  if (
    typeof text !== 'string' ||
    text.length > assetLimit ||
    new TextEncoder().encode(text).length > assetLimit
  )
    throw Error('OBJ exceeds 1 MiB.')
  const { up, scale, ground, reverse, colour } = options
  if (!['Y', 'Z'].includes(up) || !(scale > 0 && Number.isFinite(scale)))
    throw Error('Choose an up axis and a positive scale.')
  integer(colour, 0, 65535, 'Face colour')
  const points: Vector[] = [],
    lines: number[] = [],
    faces: Triangle[] = [],
    faceLines: number[] = []
  let normals = 0,
    texture = 0
  for (const [row, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = 'OBJ line ' + (row + 1)
    const [key, ...args] = raw.split('#', 1)[0].trim().split(/\s+/)
    // Do not resolve material libraries or follow external references.
    if (['', 'o', 'g', 's', 'usemtl', 'mtllib'].includes(key)) continue
    if (['v', 'vt', 'vn'].includes(key)) {
      if (
        (key === 'vt' ? args.length < 1 || args.length > 3 : args.length !== 3) ||
        !args.every((n) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(n) && Number.isFinite(+n))
      )
        throw Error(line + ' · Invalid ' + key + ' coordinates.')
      if (key === 'vn') normals++
      else if (key === 'vt') texture++
      else {
        if (points.length >= limit) throw Error(line + ' · More than 4096 vertices.')
        const [x, y, z] = args.map(Number)
        points.push(up === 'Y' ? [x, y, -z] : [x, z, y])
        lines.push(row + 1)
      }
    } else if (key === 'f') {
      if (args.length !== 3) throw Error(line + ' · Triangular faces only. Triangulate before exporting.')
      if (faces.length >= limit) throw Error(line + ' · More than 4096 faces.')
      const [a, b, c] = args.map((ref) => {
        if (!/^[+-]?\d+(?:\/[+-]?\d+|\/(?:[+-]?\d+)?\/[+-]?\d+)?$/.test(ref))
          throw Error(line + ' · Invalid face reference.')
        const ids = ref.split('/').map((part, i) => {
          if (part === '') return -1
          const count = [points.length, texture, normals][i]
          return integer(
            +part < 0 ? count + Number(part) : Number(part) - 1,
            0,
            count - 1,
            line + ' · Reference ' + ref + ' (resolved index)',
          )
        })
        return ids[0]
      })
      triangle(points[a], points[b], points[c], line)
      faces.push({ a, b: reverse ? c : b, c: reverse ? b : c, colour })
      faceLines.push(row + 1)
    } else throw Error(line + ' · Unsupported OBJ directive ' + key + '.')
  }
  if (!faces.length) throw Error('OBJ needs triangular faces.')
  const origin = [0, 1, 2].map((i) => {
    if (!ground) return 0
    const values = points.map((p) => p[i])
    return i === 1 ? Math.min(...values) : (Math.min(...values) + Math.max(...values)) / 2
  })
  const vertices = points.map(
    (p, row) =>
      p.map((n, k) => {
        const coord = Math.round((n - origin[k]) * scale)
        if (!Number.isSafeInteger(coord)) throw Error('OBJ line ' + lines[row] + ' · Coordinate overflow.')
        return coord === 0 ? 0 : coord
      }) as Vector,
  )
  faces.forEach(({ a, b, c }, i) =>
    triangle(vertices[a], vertices[b], vertices[c], 'OBJ line ' + faceLines[i]),
  )
  const mesh = { vertices, faces, priority: 0 }
  encodeMesh(mesh, lines)
  return mesh
}

export function encodeMesh(mesh: Mesh, lines?: number[], labels?: (number | null)[]) {
  const { vertices, faces, priority } = mesh
  integer(vertices.length, 3, limit, 'Vertex count')
  integer(faces.length, 1, limit, 'Face count')
  integer(priority, 0, 11, 'Priority')
  const flags: number[] = [],
    orders: number[] = [],
    indices: number[] = [],
    colours: number[] = [],
    trailer: number[] = []
  const deltas: number[][] = [[], [], []]
  let previous = [0, 0, 0]
  for (const [i, vertex] of vertices.entries()) {
    const where = lines ? 'OBJ line ' + lines[i] : 'Vertex ' + i
    if (vertex.length !== 3) throw Error(where + ' · Expected X, Y and Z.')
    const packed = [vertex[0], -vertex[1], vertex[2]]
    let mask = 0
    for (let k = 0; k < 3; k++) {
      const value = packed[k] - previous[k]
      if (value !== 0) {
        smart(deltas[k], value, where + ' · ' + 'XYZ'[k] + ' delta')
        mask |= 1 << k
      }
    }
    flags.push(mask)
    previous = packed
  }
  let last = 0
  for (const [i, { a, b, c, colour }] of faces.entries()) {
    const where = 'Face ' + i
    orders.push(1)
    for (const v of [a, b, c]) {
      integer(v, 0, vertices.length - 1, where + ' index')
      smart(indices, v - last, where + ' index delta')
      last = v
    }
    triangle(vertices[a], vertices[b], vertices[c], where)
    word(colours, colour, where + ' colour')
  }
  const groups: number[] = []
  if (labels !== undefined) {
    if (!Array.isArray(labels) || labels.length !== vertices.length)
      throw Error('Expected one label per vertex.')
    for (const [i, id] of labels.entries()) {
      if (id === null) throw Error('Vertex ' + i + ' is unassigned.')
      groups.push(integer(id, 0, 255, 'Vertex ' + i + ' label'))
    }
  }
  word(trailer, vertices.length)
  word(trailer, faces.length)
  trailer.push(0, 0, priority, 0, 0, Number(groups.length > 0))
  for (const section of [...deltas, indices]) word(trailer, section.length)
  return binary(flags, orders, groups, indices, colours, ...deltas, trailer)
}

export function editableMesh(data: Uint8Array): Mesh {
  return readMesh(data, false).mesh
}

export function rigMesh(data: Uint8Array) {
  return readMesh(data, true)
}

function readMesh(data: Uint8Array, allowLabels: boolean) {
  if (data.length < 18 || data.length > assetLimit) throw Error('Invalid OB2 size.')
  const [axes, types, priority, alpha, labels, groups] = data.subarray(-14, -8)
  const vertices = new DataView(data.buffer, data.byteOffset, data.length).getUint16(data.length - 18)
  const reasons = [
    data.subarray(0, vertices).some((flags) => flags > 7) && 'unknown vertex flags',
    axes && 'texture axes',
    types && 'face render types',
    priority === 255 && 'per-face priority',
    alpha && 'alpha',
    labels && 'face labels',
    groups && (!allowLabels || groups !== 1) && 'vertex labels',
  ].filter(Boolean)
  if (reasons.length) throw Error('Read-only OB2 · ' + reasons.join(', '))
  const model = decodeModel(data)
  const mesh: Mesh = {
    priority,
    vertices: model.vertices.map((p) => p.map((n) => Math.round(n * 128) || 0) as Vector),
    faces: model.faces.map(({ a, b, c, colour }) => ({ a, b, c, colour })),
  }
  const check = decodeModel(encodeMesh(mesh, undefined, groups ? Array.from(model.labels) : undefined))
  if (
    JSON.stringify(check.vertices) !== JSON.stringify(model.vertices) ||
    JSON.stringify(check.faces) !== JSON.stringify(model.faces)
  )
    throw Error('This mesh cannot round-trip through the OB2 encoder.')
  return { mesh, model }
}

export type Selection = { kind: 'vertex' | 'face'; index: number }
export function editMesh(
  mesh: Mesh,
  selection: Selection,
  edit: { axis: number; delta: number; snap: number } | { colour: number },
): Mesh {
  const { kind, index } = selection
  integer(index, 0, (kind === 'vertex' ? mesh.vertices : mesh.faces).length - 1, 'Selection')
  let result: Mesh
  if ('colour' in edit) {
    if (kind !== 'face') throw Error('Select a face to recolor.')
    result = { ...mesh, faces: mesh.faces.map((f, i) => (i === index ? { ...f, colour: edit.colour } : f)) }
  } else {
    const { axis, delta, snap } = edit
    integer(axis, 0, 2, 'Axis')
    integer(snap, 1, 128, 'Snap interval')
    const offset = Math.round(integer(delta, -16384, 16383, 'Translation') / snap) * snap
    const face = mesh.faces[index]
    const points = kind === 'vertex' ? [index] : [face.a, face.b, face.c]
    result = {
      ...mesh,
      vertices: mesh.vertices.map((p, i) =>
        points.includes(i) ? (p.map((n, k) => (k === axis ? n + offset : n)) as Vector) : p,
      ),
    }
  }
  encodeMesh(result)
  return result
}
