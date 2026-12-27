import { bindVertices, checkSkeleton, playback, readSet } from './animation.ts'
import { decodeModel, type Model } from './model.ts'

export function rigSet(bytes: Uint8Array) {
  const { skeleton, frames } = readSet(bytes)
  checkSkeleton(skeleton)
  const used = new Set<number>()
  for (const frame of frames) for (const step of playback(skeleton, frame).steps) used.add(step.group)
  if (!skeleton.some((b, i) => b.type && b.labels.length && used.has(i)))
    throw Error('No frames transform vertex labels in this set.')
  const ids = new Set(skeleton.flatMap((b) => Array.from(b.labels)))
  return { skeleton, frames, ids, used }
}

export function hasVertexLabels(data: Uint8Array) {
  return data.length >= 18 && data.at(-9) === 1
}

// A companion contributes to the same pivot but is never saved with the model.
export function rigParts(model: Model, from: string, names: string[], read: (name: string) => Uint8Array) {
  if (!Array.isArray(names) || names.length > 4096 || new Set([from, ...names]).size !== names.length + 1)
    throw Error('Choose distinct preview parts.')
  let vertices = model.vertices.length,
    faces = model.faces.length
  const parts = [model]
  for (const name of names) {
    const part = decodeModel(read(name))
    if (
      !part.vertices.length ||
      part.labels.length !== part.vertices.length ||
      part.axes.some((axis) => axis.some((id) => id >= part.vertices.length))
    )
      throw Error('Choose a valid preview part with vertex labels.')
    vertices += part.vertices.length
    faces += part.faces.length
    if (vertices > 4096 || faces > 4096) throw Error('Combined preview exceeds 4096 vertices or faces.')
    parts.push(part)
  }
  return parts
}

export function rigCoverage(set: ReturnType<typeof rigSet>, parts: Model[], labels: (number | null)[]) {
  const counts = new Map<number, number>()
  let unassigned = 0
  for (const label of labels) {
    if (label === null) unassigned++
    else counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const outside = [...counts.keys()].filter((id) => !set.ids.has(id))
  const bindings = bindVertices(parts, labels)
  const present = new Set(bindings.labels)
  const merged = parts.reduce((n, m) => n + m.vertices.length, 0) - bindings.positions.length
  const missing = [...set.ids].filter((id) => !present.has(id))
  const groups = set.skeleton.map((bone, i) => ({
    ...bone,
    used: set.used.has(i),
    missing: [...bone.labels].filter((id) => !present.has(id)),
  }))
  return { counts, unassigned, outside, missing, groups, merged }
}
