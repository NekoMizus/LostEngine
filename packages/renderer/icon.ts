import { decodeModel, type Model } from '../formats/model.ts'
import { anglePair, integer } from '../formats/legacy.ts'
import { transparent, type Pixels } from '../formats/pixels.ts'
import { recolors } from './assets.ts'

type Fields = Record<string, string>
export type Icon = { image: Pixels; clipped: boolean; empty: boolean }
type Point = { x: number; y: number; z: number; depth: number }
const side = 32

export function iconSettings(fields: Fields) {
  function angle(key: string) {
    return integer(Number(fields[key] ?? 0), 0, 2047, key)
  }
  function offset(key: string) {
    const n = integer(Number(fields[key] ?? 0), -32768, 65535, key)
    return n > 32767 ? n - 65536 : n
  }
  return {
    pitch: angle('2dxan'),
    yaw: angle('2dyan'),
    roll: angle('2dzan'),
    x: offset('2dxof'),
    y: offset('2dyof'),
    zoom: integer(Number(fields['2dzoom'] ?? 2000), 0, 65535, '2dzoom'),
  }
}

// In model units Y points down. The vertical offset moves both the eye and its depth.
function project(vertices: number[][], fields: Fields): Point[] {
  const { pitch, yaw, roll, x, y, zoom } = iconSettings(fields)
  const [sx, cx] = anglePair(pitch),
    [sy, cy] = anglePair(yaw),
    [sz, cz] = anglePair(roll)
  const height = vertices.reduce((h, p) => Math.max(h, -p[1]), 0)
  const eyeY = ((sx * zoom) >> 16) + Math.trunc(height / 2) + y,
    eyeZ = ((cx * zoom) >> 16) + y
  const origin = (eyeY * sx + eyeZ * cx) >> 16
  return vertices.map(([u, v, w]) => {
    const a = (v * sz + u * cz) >> 16
    const b = ((v * cz - u * sz) >> 16) + eyeY
    const c = ((w * cy - a * sy) >> 16) + eyeZ
    const dx = ((w * sy + a * cy) >> 16) + x,
      dy = (b * cx - c * sx) >> 16,
      z = (b * sx + c * cx) >> 16
    return {
      x: 16 + Math.trunc((dx << 9) / (z || 1)),
      y: 16 + Math.trunc((dy << 9) / (z || 1)),
      z,
      depth: z - origin,
    }
  })
}

// Accumulate the directional light contribution before rotating the object.
function lighting(model: Model, vertices: number[][], fields: Fields) {
  const ambient = 64 + integer(Number(fields.ambient ?? 0), -128, 127, 'ambient')
  const scale = ((768 + 5 * integer(Number(fields.contrast ?? 0), -128, 127, 'contrast')) * 71) >> 8
  const sums = vertices.map(() => ({ light: 0, n: 0 }))
  const flat = model.faces.map(({ a, b, c, flat }) => {
    const [x, y, z] = vertices[b].map((v, i) => v - vertices[a][i])
    const [u, v, w] = vertices[c].map((v, i) => v - vertices[a][i])
    let normal = [y * w - z * v, z * u - x * w, x * v - y * u]
    while (normal.some((n) => Math.abs(n) > 8192)) normal = normal.map((n) => n >> 1)
    const size = Math.trunc(Math.hypot(...normal)) || 1
    const [nx, ny, nz] = normal.map((n) => Math.trunc((256 * n) / size))
    const light = -50 * (nx + nz) - 10 * ny
    if (!flat)
      for (const i of [a, b, c]) {
        sums[i].light += light
        sums[i].n++
      }
    return ambient + Math.trunc(light / Math.trunc(scale * 1.5))
  })
  return { flat, smooth: sums.map(({ light, n }) => ambient + Math.trunc(light / (scale * (n || 1)))) }
}

// Use nominal client brightness. Play adds a small random variation to the palette.
const palette = new Uint32Array(65536)
function rgb(hsl: number) {
  if (palette[hsl]) return palette[hsl]
  const h = ((hsl >> 10) + 0.5) / 64,
    s = (((hsl >> 7) & 7) + 0.5) / 8,
    l = (hsl & 127) / 128
  const amplitude = s * Math.min(l, 1 - l)
  function channel(n: number) {
    const k = (n + 12 * h) % 12
    const value = l - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.trunc(256 * Math.pow(Math.trunc(value * 256) / 256, 0.8))
  }
  return (palette[hsl] = (channel(0) << 16) + (channel(8) << 8) + channel(4))
}

type Corner = Point & { shade: number }
function triangle(pixels: Uint32Array, corners: Corner[]) {
  const [top, mid, bottom] = corners.sort((a, b) => a.y - b.y)
  function edge(a: Corner, b: Corner, y: number) {
    // Client edges advance in 16.16 for positions and 17.15 for shades.
    const step = (v: number) => Math.trunc(v / (b.y - a.y)) * (y - a.y)
    return {
      x: a.x + (step((b.x - a.x) * 65536) >> 16),
      shade: a.shade * 256 + (step((b.shade - a.shade) * 32768) >> 7),
    }
  }
  // Clip the spans, including the loop limits, before touching the 32 × 32 buffer.
  for (let y = Math.max(top.y, 0); y < Math.min(side, bottom.y); y++) {
    let left = edge(top, bottom, y),
      right = y < mid.y ? edge(top, mid, y) : edge(mid, bottom, y)
    if (left.x > right.x) [left, right] = [right, left]
    if (left.x === right.x) continue
    const step = Math.trunc((right.shade - left.shade) / (right.x - left.x))
    for (let x = Math.max(0, left.x); x < Math.min(side - 1, right.x); x++) {
      pixels[y * side + x] = rgb((left.shade + (x - left.x) * step) >> 8)
    }
  }
}

function outline(pixels: Uint32Array) {
  for (let i = 0; i < pixels.length; i++) {
    if (
      !pixels[i] &&
      ((i % side && pixels[i - 1] > 1) ||
        (i % side < 31 && pixels[i + 1] > 1) ||
        pixels[i - side] > 1 ||
        pixels[i + side] > 1)
    )
      pixels[i] = 1
  }
  for (let i = pixels.length - 1; i >= 0; i--)
    if (!pixels[i] && i % side && pixels[i - side - 1]) pixels[i] = 3153952
  for (let i = 0; i < pixels.length; i++) if (!pixels[i]) pixels[i] = transparent
}

export function inventoryIcon(models: Record<string, Uint8Array>, fields: Fields): Icon {
  const data = models[fields.model]
  if (!fields.model || !(data instanceof Uint8Array))
    throw Error('Missing inventory model · ' + (fields.model || 'none linked'))
  const model = decodeModel(data)
  const resize = ['resizex', 'resizey', 'resizez'].map((k) => integer(Number(fields[k] ?? 128), 0, 65535, k))
  const vertices = model.vertices.map((p) => p.map((v, i) => Math.trunc(v * resize[i] * (i === 1 ? -1 : 1))))
  const points = project(vertices, fields)
  const light = lighting(model, vertices, fields)
  const colors = recolors(fields, true)
  const pixels = new Uint32Array(side * side)
  let clipped = false
  const faces = model.faces.map(({ a, b, c }, i) => ({
    i,
    depth: Math.trunc((points[a].depth + points[b].depth + points[c].depth) / 3),
  }))
  for (const { i } of faces.sort((a, b) => b.depth - a.depth)) {
    const face = model.faces[i]
    const ids = [face.a, face.b, face.c]
    const [a, b, c] = ids.map((k) => points[k])
    if (face.alpha === 255) continue
    if (Math.min(a.z, b.z, c.z) <= 0) {
      clipped = true
      continue
    }
    if ((a.x - b.x) * (c.y - b.y) <= (a.y - b.y) * (c.x - b.x)) continue
    if ([a, b, c].some((p) => p.x < 0 || p.x >= side || p.y < 0 || p.y > side)) clipped = true
    const hsl = face.texture >= 0 ? 64 : (colors.get(face.colour) ?? face.colour)
    triangle(
      pixels,
      ids.map((k) => {
        const intensity = face.flat ? light.flat[i] : light.smooth[k]
        const shade = (hsl & 0xff80) + Math.max(2, Math.min(126, ((hsl & 127) * intensity) >> 7))
        return { ...points[k], shade }
      }),
    )
  }
  const empty = !pixels.some(Boolean)
  outline(pixels)
  return { image: { width: side, height: side, pixels }, clipped, empty }
}
