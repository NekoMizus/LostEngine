import type { Region } from '../core/api.ts'
import { Box3, Frustum, Matrix4, type OrthographicCamera, type Vector3 } from 'three'
import { origin, squareName } from '../formats/map.ts'

export type Chunk = { x: number; z: number; name: string; id: string }
export function coverage(
  camera: OrthographicCamera,
  target: Vector3,
  maps: Map<string, { x: number; z: number }>,
  plane: number,
) {
  camera.updateMatrixWorld()
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
  const box = new Box3()
  // Each JM2 level can add up to 255/16 units of height.
  function intersects(x: number, z: number, size: number, pad: number) {
    box.min.set(x - pad, 0, -z - size - pad)
    box.max.set(x + size + pad, 16 * (plane + 1), -z + pad)
    return frustum.intersectsBox(box)
  }
  const chunks: (Chunk & { priority: number })[] = []
  const wanted = new Set<string>()
  const keep = new Set<string>()
  const retain = new Set<string>()
  for (const [name, { x, z }] of maps) {
    if (!intersects(x, z, 64, 128)) continue
    keep.add(name)
    if (!intersects(x, z, 64, 64)) continue
    for (const a of [x, x + 32])
      for (const b of [z, z + 32]) {
        const id = a + ',' + b
        if (!intersects(a, b, 32, 48)) continue
        retain.add(id)
        if (!intersects(a, b, 32, 16)) continue
        const priority =
          Math.hypot(a + 16 - target.x, b + 16 + target.z) + (intersects(a, b, 32, 0) ? 0 : 100000)
        chunks.push({ x: a, z: b, name, id, priority })
      }
  }
  chunks.sort((a, b) => a.priority - b.priority)
  for (const c of chunks) wanted.add(c.name)
  for (const { name } of chunks) {
    const { x, z } = maps.get(name)!
    for (const dx of [-64, 0, 64])
      for (const dz of [-64, 0, 64]) {
        const n = squareName(x + dx, z + dz)
        if (maps.has(n)) {
          wanted.add(n)
          keep.add(n)
        }
      }
  }
  return { chunks, names: [...wanted], keep, retain }
}
export function mapOrigins(names: string[]) {
  return new Map(names.map((n) => [n, origin(n)]))
}

// Retain unaffected chunks when edits replace an entire parsed square.
export function changedChunks(previous: Region, next: Region) {
  const changed = new Set<string>()
  for (const name of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    const before = previous[name],
      after = next[name]
    if (before === after) continue
    const o = origin(name)
    if (!before || !after) {
      for (let x = -32; x <= 64; x += 32)
        for (let z = -32; z <= 64; z += 32) changed.add(o.x + x + ',' + (o.z + z))
      continue
    }
    function mark(x: number, z: number, pad = 0) {
      for (let a = (x - pad) & ~31; a <= x + pad; a += 32)
        for (let b = (z - pad) & ~31; b <= z + pad; b += 32) changed.add(o.x + a + ',' + (o.z + b))
    }
    for (const field of ['land', 'npcs', 'objects'] as const) {
      const old = before[field],
        current = after[field]
      for (const k of new Set([...old.keys(), ...current.keys()])) {
        if (JSON.stringify(old.get(k)) !== JSON.stringify(current.get(k)))
          mark((k >> 6) & 63, k & 63, field === 'land' ? 2 : 0)
      }
    }
    for (let i = 0; i < Math.max(before.locs.length, after.locs.length); i++) {
      const a = before.locs[i],
        b = after.locs[i]
      if (JSON.stringify(a) === JSON.stringify(b)) continue
      if (a) mark(a.x, a.z)
      if (b) mark(b.x, b.z)
    }
  }
  return changed
}
