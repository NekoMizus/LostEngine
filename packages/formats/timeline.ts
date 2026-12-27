import { checkSkeleton, readSet, type AnimationSet, type Keyframe } from './animation.ts'
import { integer } from './legacy.ts'
import type { Definition } from './definitions.ts'

export type PoseEdit = { group: number; axis: number; value: number }
export type Key = { frame: number; delay: number; override: number; changes: PoseEdit[] }
export type Timeline = { name: string; set: AnimationSet; keys: Key[] }

export function timeline(
  seq: Definition,
  sets: Record<string, Uint8Array>,
  ids: Map<string, number>,
): Timeline {
  const fields = seq.fields
  const frames = Object.keys(fields).filter((k) => /^frame\d+$/.test(k)).length
  integer(frames, 1, 255, 'Sequence length')
  if (Object.keys(fields).some((k) => /^iframe\d+$/.test(k))) throw Error('Secondary frames are read-only.')
  const ordered = Array.from({ length: frames }, (_, i) => {
    const id = ids.get(fields['frame' + (i + 1)])
    if (id === undefined) throw Error('Missing frame ' + (i + 1) + '.')
    return id
  })
  for (const [name, data] of Object.entries(sets)) {
    // Frame IDs are the leading table, independent of each section's byte count.
    if (data.length < 2) continue
    const view = new DataView(data.buffer, data.byteOffset, data.length)
    const count = view.getUint16(0)
    if (2 + 3 * count > data.length) continue
    for (let i = 0; i < count; i++) {
      if (view.getUint16(2 + 3 * i) !== ordered[0]) continue
      const set = readSet(data)
      checkSkeleton(set.skeleton)
      const keys = ordered.map((id, k) => {
        const original = set.frames.find((f) => f.id === id)
        if (!original) throw Error('Sequences spanning several animation sets are read-only.')
        const override = integer(Number(fields['delay' + (k + 1)] ?? 0), 0, 32767, 'Sequence delay')
        return { frame: id, delay: original.delay, override, changes: [] }
      })
      return { name, set, keys }
    }
  }
  throw Error('Animation set not found.')
}

export function keyframe(set: AnimationSet, key: Key, labels: Set<number>): Keyframe {
  const original = set.frames.find((f) => f.id === key.frame)
  if (!original) throw Error('Choose a frame in the source set.')
  integer(key.delay, 0, 255, 'Frame delay')
  integer(key.override, 0, 32767, 'Sequence delay')
  const { masks, values } = structuredClone(original)
  if (!Array.isArray(key.changes) || key.changes.length > set.skeleton.length * 3)
    throw Error('Invalid channel edits.')
  const seen = new Set<number>()
  for (const { group, axis, value } of key.changes) {
    integer(group, 0, set.skeleton.length - 1, 'Transform')
    integer(axis, 0, 2, 'Axis')
    const bone = set.skeleton[group]
    if (![1, 2, 3].includes(bone.type) || !bone.labels.some((label) => labels.has(label)))
      throw Error('Choose a translation, rotation or scale affecting the linked model.')
    if (seen.has(3 * group + axis)) throw Error('Duplicate channel edit.')
    seen.add(3 * group + axis)
    while (masks.length <= group) {
      values.push(Array(3).fill(set.skeleton[masks.length].type === 3 ? 128 : 0))
      masks.push(0)
    }
    masks[group] |= 1 << axis
    values[group][axis] = integer(value, -16384, 16383, 'Channel value')
  }
  return { id: original.id, delay: key.delay, masks, values }
}

export function changeChannel(key: Key, edit: PoseEdit): Key {
  return {
    ...key,
    changes: [...key.changes.filter((c) => c.group !== edit.group || c.axis !== edit.axis), edit],
  }
}

export function moveKey(keys: Key[], index: number, action: 'duplicate' | 'delete' | 'previous' | 'next') {
  integer(index, 0, keys.length - 1, 'Frame index')
  const next = keys.slice()
  if (action === 'delete') next.splice(index, 1)
  else if (action === 'duplicate') next.splice(index + 1, 0, structuredClone(keys[index]))
  else {
    const target = integer(index + (action === 'previous' ? -1 : 1), 0, keys.length - 1, 'New position')
    next.splice(target, 0, ...next.splice(index, 1))
  }
  integer(next.length, 1, 255, 'Sequence length')
  return next
}
