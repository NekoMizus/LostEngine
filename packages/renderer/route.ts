import * as T from 'three'
import type { Route, RouteResult } from '../core/route.ts'
import type { Point } from '../formats/map.ts'
import type { Landscape } from './terrain.ts'

// Batch the entire overlay into one mesh, including the outlines and crosses.
export function routeMesh(land: Landscape, route: Route, size: number, result?: RouteResult) {
  const vertices: number[] = [],
    colors: number[] = []
  const center = (p: Point) => new T.Vector3(p.x + 0.5, land.center(p) + 0.11, -p.z - 0.5)
  const offset = (p: T.Vector3, x: number, z: number) => p.clone().add(new T.Vector3(x, 0, z))
  function line(a: T.Vector3, b: T.Vector3, width: number, color: number) {
    const side = new T.Vector3(a.z - b.z, 0, b.x - a.x).setLength(width / 2)
    const rgb = new T.Color(color)
    for (const [p, k] of [
      [a, -1],
      [b, -1],
      [a, 1],
      [a, 1],
      [b, -1],
      [b, 1],
    ] as const) {
      vertices.push(p.x + side.x * k, p.y, p.z + side.z * k)
      colors.push(rgb.r, rgb.g, rgb.b)
    }
  }
  const path = result?.path.map(center) ?? []
  for (const [width, color] of [
    [0.28, 0x10354a],
    [0.16, 0x62efff],
  ])
    for (let i = 1; i < path.length; i++) line(path[i - 1], path[i], width, color)

  function marker(p: Point, color: number, r: number) {
    const c = center(p)
    for (const sign of [-1, 1]) {
      line(offset(c, -r, r * sign), offset(c, r, r * sign), 0.09, color)
      line(offset(c, r * sign, -r), offset(c, r * sign, r), 0.09, color)
    }
    if (size === 2) {
      const corners = [
        c,
        center({ ...p, x: p.x + 1 }),
        center({ ...p, x: p.x + 1, z: p.z + 1 }),
        center({ ...p, z: p.z + 1 }),
      ]
      const border = corners.map((v, i) => offset(v, i === 0 || i === 3 ? -0.48 : 0.48, i < 2 ? 0.48 : -0.48))
      for (let i = 0; i < 4; i++) line(border[i], border[(i + 1) % 4], 0.055, color)
    }
  }
  marker(route.start, 0x55ff9a, 0.3)
  if (route.end) marker(route.end, 0xffd354, 0.42)
  const failure = result?.failure
  if (failure) {
    const c = center(failure.to)
    const unknown = failure.step.movement === 'Unknown'
    for (const sign of [-1, 1]) {
      const a = offset(c, -0.28, 0.28 * sign),
        b = offset(c, 0.28, -0.28 * sign)
      if (unknown)
        for (const t of [0, 0.4, 0.8]) line(a.clone().lerp(b, t), a.clone().lerp(b, t + 0.2), 0.1, 0xe6e9ff)
      else {
        line(a, b, 0.17, 0x530616)
        line(a, b, 0.09, 0xff5353)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const mesh = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    }),
  )
  mesh.renderOrder = 10
  return mesh
}
