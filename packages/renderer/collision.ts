import * as T from 'three'
import { directions, terrainAt, type CollisionIndex } from '../core/collision.ts'
import type { Landscape } from './terrain.ts'
import { squareName, type Point } from '../formats/map.ts'

export function pickDirection(x: number, z: number) {
  const dx = x - Math.floor(x) - 0.5,
    dz = z - Math.floor(z) - 0.5
  return (Math.round((Math.atan2(dz, -dx) * 4) / Math.PI) + 8) % 8
}

const red = new T.Color(0xff424d),
  orange = new T.Color(0xffa233),
  violet = new T.Color(0xc893ff),
  unknown = new T.Color(0xc5cedd)

// A single transparent mesh per chunk, separate from scenery and spawn picking.
export function collisionMesh(
  index: CollisionIndex,
  land: Landscape,
  start: { x: number; z: number },
  channel: 'movement' | 'projectiles',
) {
  const vertices: number[] = [],
    colors: number[] = []
  const solid = channel === 'movement' ? orange : violet
  for (let x = start.x; x < start.x + 32; x++)
    for (let z = start.z; z < start.z + 32; z++) {
      const floor = channel === 'movement' && !!(terrainAt(index, x, z)!.tile.flags & 1)
      let filled = false,
        walls = 0,
        unresolved = 0
      for (const b of index.cells.get(x + ',' + z) ?? []) {
        if (b.unknown) unresolved |= b.sides || 255
        else if (b[channel]) {
          walls |= b.sides
          if (!b.sides) filled = true
        }
      }
      if (!(x & 63) && !index.region[squareName(x - 1, z)]) unresolved |= 1
      if ((x & 63) === 63 && !index.region[squareName(x + 1, z)]) unresolved |= 16
      if (!(z & 63) && !index.region[squareName(x, z - 1)]) unresolved |= 64
      if ((z & 63) === 63 && !index.region[squareName(x, z + 1)]) unresolved |= 4
      if (!floor && !filled && !walls && !unresolved) continue
      const [sw, se, ne, nw] = land.corners(x, z, index.level)
      function vertex(u: number, v: number, c: T.Color, alpha: number) {
        u += 0.5
        v += 0.5
        vertices.push(x + u, (sw * (1 - u) + se * u) * (1 - v) + (nw * (1 - u) + ne * u) * v + 0.04, -z - v)
        colors.push(c.r, c.g, c.b, alpha)
      }
      function tile(r: number, c: T.Color) {
        for (const [u, v] of [
          [-r, -r],
          [r, -r],
          [r, r],
          [-r, -r],
          [r, r],
          [-r, r],
        ])
          vertex(u, v, c, 0.5)
      }
      if (floor) tile(0.46, red)
      if (filled) tile(floor ? 0.29 : 0.4, solid)
      for (let side = 0; side < 8; side++) {
        const bit = 1 << side
        if (!((walls | unresolved) & bit)) continue
        const [dx, dz] = directions[side]
        const point = (a: number, b: number, c: T.Color) => vertex(dx * a - dz * b, dz * a + dx * b, c, 1)
        function bar(center: number, r: number, c: T.Color) {
          const d = side % 2 ? 0.37 : 0.455
          for (const [a, b] of [
            [d, -r],
            [d + 0.045, -r],
            [d, r],
            [d, r],
            [d + 0.045, -r],
            [d + 0.045, r],
          ])
            point(a, b + center, c)
        }
        if (walls & bit) {
          bar(0, side % 2 ? 0.095 : 0.47, solid)
          const tip = side % 2 ? 0.36 : 0.44
          point(tip, 0, solid)
          point(tip - 0.15, 0.1, solid)
          point(tip - 0.15, -0.1, solid)
        }
        if (unresolved & bit)
          for (const t of [-1, 0, 1]) bar(t * (side % 2 ? 0.075 : 0.3), side % 2 ? 0.024 : 0.09, unknown)
      }
    }
  if (!vertices.length) return
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  const mesh = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      forceSinglePass: true,
    }),
  )
  mesh.renderOrder = 2
  return mesh
}

export function edgeArrow(land: Landscape, from: Point, to: Point, color: number) {
  const center = (p: Point) => new T.Vector3(p.x + 0.5, land.center(p) + 0.12, -p.z - 0.5)
  const start = center(from),
    delta = center(to).sub(start)
  const arrow = new T.ArrowHelper(delta.clone().normalize(), start, delta.length(), color, 0.32, 0.24)
  arrow.traverse((child) => {
    if (child instanceof T.Line || child instanceof T.Mesh) {
      child.renderOrder = 11
      child.userData.shared = true
      child.material.transparent = true
      child.material.depthTest = false
    }
  })
  return arrow
}
