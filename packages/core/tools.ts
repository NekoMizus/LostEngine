import { squareName, type Placement, type Point } from '../formats/map.ts'

// Use the primary placement as the pivot, preserving relative world offsets.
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

export function stroke(points: Map<string, Point>, from: Point, to: Point, size: number, clip?: string) {
  const steps = Math.max(1, Math.abs(to.x - from.x), Math.abs(to.z - from.z))
  const r = Math.floor(size / 2)
  for (let i = 0; i <= steps; i++) {
    const cx = Math.round(from.x + ((to.x - from.x) * i) / steps)
    const cz = Math.round(from.z + ((to.z - from.z) * i) / steps)
    for (let x = cx - r; x <= cx + r; x++)
      for (let z = cz - r; z <= cz + r; z++) {
        if (clip && squareName(x, z) !== clip) continue
        const p = { x, z, level: to.level }
        points.set(p.level + ':' + x + ',' + z, p)
      }
  }
}
