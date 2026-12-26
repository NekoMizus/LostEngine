// Terrain shape tables adapted from LostCityRS Client-TS 289 (see THIRD_PARTY_NOTICES.txt).
// prettier-ignore
const defShapeP: Int8Array[] = [
    Int8Array.of(1, 3, 5, 7),
    Int8Array.of(1, 3, 5, 7),
    Int8Array.of(1, 3, 5, 7),
    Int8Array.of(1, 3, 5, 7, 6),
    Int8Array.of(1, 3, 5, 7, 6),
    Int8Array.of(1, 3, 5, 7, 6),
    Int8Array.of(1, 3, 5, 7, 6),
    Int8Array.of(1, 3, 5, 7, 2, 6),
    Int8Array.of(1, 3, 5, 7, 2, 8),
    Int8Array.of(1, 3, 5, 7, 2, 8),
    Int8Array.of(1, 3, 5, 7, 11, 12),
    Int8Array.of(1, 3, 5, 7, 11, 12),
    Int8Array.of(1, 3, 5, 7, 13, 14)
] // shape points

// prettier-ignore
const defShapeF: Int8Array[] = [
    Int8Array.of(0, 1, 2, 3, 0, 0, 1, 3),
    Int8Array.of(1, 1, 2, 3, 1, 0, 1, 3),
    Int8Array.of(0, 1, 2, 3, 1, 0, 1, 3),
    Int8Array.of(0, 0, 1, 2, 0, 0, 2, 4, 1, 0, 4, 3),
    Int8Array.of(0, 0, 1, 4, 0, 0, 4, 3, 1, 1, 2, 4),
    Int8Array.of(0, 0, 4, 3, 1, 0, 1, 2, 1, 0, 2, 4),
    Int8Array.of(0, 1, 2, 4, 1, 0, 1, 4, 1, 0, 4, 3),
    Int8Array.of(0, 4, 1, 2, 0, 4, 2, 5, 1, 0, 4, 5, 1, 0, 5, 3),
    Int8Array.of(0, 4, 1, 2, 0, 4, 2, 3, 0, 4, 3, 5, 1, 0, 4, 5),
    Int8Array.of(0, 0, 4, 5, 1, 4, 1, 2, 1, 4, 2, 3, 1, 4, 3, 5),
    Int8Array.of(0, 0, 1, 5, 0, 1, 4, 5, 0, 1, 2, 4, 1, 0, 5, 3, 1, 5, 4, 3, 1, 4, 2, 3),
    Int8Array.of(1, 0, 1, 5, 1, 1, 4, 5, 1, 1, 2, 4, 0, 0, 5, 3, 0, 5, 4, 3, 0, 4, 2, 3),
    Int8Array.of(1, 0, 5, 4, 1, 0, 1, 5, 0, 0, 4, 3, 0, 4, 5, 3, 0, 5, 2, 3, 0, 1, 2, 5)
] // shape faces

import * as T from 'three'
import { emptyTile, key, squareName, type Point } from '../formats/map.ts'
import type { Region } from '../core/api.ts'
import type { Assets } from './assets.ts'
function noise(x: number, y: number) {
  const k = x + y * 57,
    n = (k << 13) ^ k
  return ((Math.imul(n, Math.imul(Math.imul(n, n), 15731) + 789221) + 1376312589) >> 19) & 255
}
function smooth(x: number, z: number) {
  const corners = noise(x - 1, z - 1) + noise(x - 1, z + 1) + noise(x + 1, z - 1) + noise(x + 1, z + 1)
  const edges = noise(x - 1, z) + noise(x + 1, z) + noise(x, z - 1) + noise(x, z + 1)
  return (corners >> 4) + (edges >> 3) + (noise(x, z) >> 2)
}
function sample(x: number, z: number, s: number) {
  const i = Math.floor(x / s),
    j = Math.floor(z / s)
  function blend(a: number, b: number, p: number) {
    const f = (65536 - ((Math.cos(((p % s) * Math.PI) / s) * 65536) | 0)) >> 1
    return ((a * (65536 - f)) >> 16) + ((b * f) >> 16)
  }
  return blend(blend(smooth(i, j), smooth(i + 1, j), x), blend(smooth(i, j + 1), smooth(i + 1, j + 1), x), z)
}
export function baseHeight(x: number, z: number) {
  x += 932731
  z += 556238
  const raw =
    sample(x + 45365, z + 91923, 4) -
    128 +
    ((sample(x + 10294, z + 37821, 2) - 128) >> 1) +
    ((sample(x, z, 1) - 128) >> 2)
  return Math.min(60, Math.max(10, ((raw * 0.3) | 0) + 35)) / 16
}
const coords = [
  [0, 0],
  [0.5, 0],
  [1, 0],
  [1, 0.5],
  [1, 1],
  [0.5, 1],
  [0, 1],
  [0, 0.5],
  [0.5, 0.25],
  [0.75, 0.5],
  [0.5, 0.75],
  [0.25, 0.5],
  [0.25, 0.25],
  [0.75, 0.25],
  [0.75, 0.75],
  [0.25, 0.75],
]
type Bounds = { x: number; z: number; radius: number }
export class Landscape {
  region: Region
  heights = new Map<number, number>()
  colors = new Map<number, T.Color>()
  assets: Assets
  constructor(assets: Assets, region: Region) {
    this.assets = assets
    this.region = region
  }
  tile(x: number, z: number, level: number) {
    return this.region[squareName(x, z)]?.land.get(key({ x: x & 63, z: z & 63, level })) ?? emptyTile
  }
  height(x: number, z: number, level: number): number {
    const id = (level * 16384 + x) * 16384 + z
    let h = this.heights.get(id)
    if (h !== undefined) return h
    const t = this.tile(x, z, level)
    const step = t.h ? (t.h === 1 ? 0 : t.h / 16) : level ? 1.875 : baseHeight(x, z)
    h = step + (level ? this.height(x, z, level - 1) : 0)
    this.heights.set(id, h)
    return h
  }
  corners(x: number, z: number, l: number) {
    return [
      this.height(x, z, l),
      this.height(x + 1, z, l),
      this.height(x + 1, z + 1, l),
      this.height(x, z + 1, l),
    ]
  }
  center(p: Point) {
    return this.corners(p.x, p.z, p.level).reduce((a, b) => a + b) / 4
  }
  colour(id: number) {
    let color = this.colors.get(id)
    if (!color) {
      const field = this.assets.floors.get(id)?.fields
      color = new T.Color(Number(field?.colour ?? 0x565d39))
      this.colors.set(id, color)
    }
    return color
  }
  // Blend corner colours across neighboring grass and dirt underlays.
  blend(x: number, z: number, l: number, base: T.Color) {
    const c = new T.Color(0)
    let count = 0
    for (let i = x - 2; i <= x + 1; i++)
      for (let j = z - 2; j <= z + 1; j++) {
        const u = this.tile(i, j, l).u
        if (u) {
          c.add(this.colour(u))
          count++
        }
      }
    return count ? c.multiplyScalar(1 / count).lerp(base, 0.16) : base
  }
  // A separate picking surface follows just the working plane, including tiles with no floor yet.
  editSurface(bounds: Bounds, level: number) {
    const size = bounds.radius * 2
    const geometry = new T.PlaneGeometry(size, size, size, size)
    const positions = geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const x = bounds.x + positions.getX(i),
        z = bounds.z + positions.getY(i)
      positions.setXYZ(i, x, this.height(x, z, level), -z)
    }
    const surface = new T.Mesh(geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }))
    surface.visible = false
    return surface
  }
  mesh(bounds: Bounds, plane: number, grid: boolean) {
    const group = new T.Group()
    const positions: number[] = [],
      cols: number[] = [],
      uv: number[] = [],
      lines: number[] = []
    const batches = new Map<number, number[]>()
    const corners = new Map<number, T.Color>()
    for (let l = 0; l <= plane; l++)
      for (let x = bounds.x - bounds.radius; x < bounds.x + bounds.radius; x++)
        for (let z = bounds.z - bounds.radius; z < bounds.z + bounds.radius; z++) {
          const t = this.tile(x, z, l)
          if (!t.u && !t.o) continue
          const heights = this.corners(x, z, l),
            s = t.o ? t.shape + 1 : 0,
            r = t.rotation
          const floor = this.assets.floors.get(t.o)?.fields
          const texture = this.assets.textureIds.get(floor?.texture ?? '') ?? -1
          const points = defShapeP[s]
          const faces = defShapeF[s]
          const base = this.colour(t.u),
            overlay = this.colour(t.o)
          if (grid && l === plane)
            lines.push(
              x,
              heights[0] + 0.012,
              -z,
              x + 1,
              heights[1] + 0.012,
              -z,
              x,
              heights[0] + 0.012,
              -z,
              x,
              heights[3] + 0.012,
              -z - 1,
            )
          for (let j = 0; j < faces.length; j += 4) {
            const top = !!faces[j]
            if ((!top && !t.u) || (top && Number(floor?.colour) === 0xff00ff)) continue
            const tex = top ? texture : -1
            const indices = batches.get(tex) ?? []
            for (let k = 1; k <= 3; k++) {
              let [a, b] = coords[points[faces[j + k]] - 1]
              for (let i = 0; i < r; i++) [a, b] = [b, 1 - a]
              const h =
                (heights[0] * (1 - a) + heights[1] * a) * (1 - b) +
                (heights[3] * (1 - a) + heights[2] * a) * b
              indices.push(positions.length / 3)
              positions.push(x + a, h, -z - b)
              let c = overlay
              if (!top) {
                const id = ((x + a) * 4 + l * 65536) * 65536 + (z + b) * 4
                c = corners.get(id) ?? this.blend(Math.round(x + a), Math.round(z + b), l, base)
                corners.set(id, c)
              }
              if (tex >= 0) cols.push(1, 1, 1)
              else cols.push(c.r, c.g, c.b)
              uv.push(a, 1 - b)
            }
            batches.set(tex, indices)
          }
        }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(cols, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    const indices: number[] = [],
      materials: T.MeshStandardMaterial[] = []
    for (const [id, values] of batches) {
      geometry.addGroup(indices.length, values.length, materials.length)
      materials.push(this.assets.material(id))
      for (const v of values) indices.push(v)
    }
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const terrain = new T.Mesh(geometry, materials)
    terrain.name = 'terrain'
    terrain.receiveShadow = true
    group.add(terrain)
    if (lines.length)
      group.add(
        new T.LineSegments(
          new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(lines, 3)),
          new T.LineBasicMaterial({ transparent: true, opacity: 0.19 }),
        ),
      )
    return group
  }
}
