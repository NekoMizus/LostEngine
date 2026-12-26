import { key, type Placement, type Point } from '../formats/map.ts'

// Use the primary placement as the pivot, keeping offsets in square-local space.
export function arrange(items: Placement[], target: Point, turns: number) {
  const pivot = items[0]
  return items.map((p) => {
    let x = p.x - pivot.x,
      z = p.z - pivot.z
    for (let i = 0; i < (turns + 4) % 4; i++) [x, z] = [z, -x]
    return {
      ...p,
      x: target.x + x,
      z: target.z + z,
      level: target.level + p.level - pivot.level,
      angle: (p.angle + turns + 4) % 4,
    }
  })
}

export function stroke(points: Map<number, Point>, from: Point, to: Point, size: number) {
  const steps = Math.max(1, Math.abs(to.x - from.x), Math.abs(to.z - from.z))
  const r = Math.floor(size / 2)
  for (let i = 0; i <= steps; i++) {
    const cx = Math.round(from.x + ((to.x - from.x) * i) / steps)
    const cz = Math.round(from.z + ((to.z - from.z) * i) / steps)
    for (let x = cx - r; x <= cx + r; x++)
      for (let z = cz - r; z <= cz + r; z++) {
        if (x < 0 || x > 63 || z < 0 || z > 63) continue
        const p = { x, z, level: to.level }
        points.set(key(p), p)
      }
  }
}
