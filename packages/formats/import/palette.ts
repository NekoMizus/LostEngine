import { hsl15 } from '../colour.ts'
import { check } from '../../cache/checks.ts'
import type { Graphic } from './graphic.ts'

// Use the same lightness curve as the model preview. Keep the original packed
// HSL word when reducing a model palette so recolour keys survive the round trip.
export function rgbOf(hsl: number) {
  const h = (hsl >> 10) / 64 + 1 / 128,
    s = ((hsl >> 7) & 7) / 8 + 1 / 16,
    l = Math.pow((hsl & 127) / 128, 0.85)
  const channel = (offset: number) => {
    const k = (offset + 12 * h) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return (channel(0) << 16) | (channel(8) << 8) | channel(4)
}

export function distance(a: number, b: number) {
  const r = (a >> 16) - (b >> 16),
    g = ((a >> 8) & 255) - ((b >> 8) & 255),
    blue = (a & 255) - (b & 255)
  return 2 * r * r + 3 * g * g + blue * blue
}

function closest(rgb: number, palette: number[], colour: (n: number) => number) {
  let best = Infinity,
    key = -1
  for (const n of palette) {
    const score = distance(rgb, colour(n))
    if (score < best) {
      key = n
      best = score
    }
  }
  return { key, score: best }
}

// Start with the dominant paint. Each additional colour covers the largest
// remaining weighted error. Rare but contrasting trim survives even when most
// of the surface is one material. Use actual samples to keep outlines sharp.
export function paletteMap(
  counts: Map<number, number>,
  budget: number,
  reference: number[],
  packed = false,
  protectedColours = new Set<number>(),
) {
  const colour = packed ? rgbOf : (n: number) => n
  const result = new Map<number, number>()
  const native = reference.filter((n) => !protectedColours.has(n) && (packed || n !== 0xff00ff))
  const samples = []
  for (const [key, count] of counts) {
    if (protectedColours.has(key)) result.set(key, key)
    else samples.push({ key, rgb: colour(key), weight: Math.pow(count, 0.35), error: Infinity, paint: key })
  }
  if (!samples.length) return result
  const used = new Set<number>()
  let seed = samples.reduce((a, b) => (a.weight >= b.weight ? a : b))
  const limit = Math.max(1, budget - result.size)
  for (let i = 0; i < limit; i++) {
    const match = closest(seed.rgb, native, colour)
    let paint = seed.key
    if (match.score <= 6 * 18 ** 2 && !used.has(match.key)) {
      // Keep the original hue even for dark colours that are close in RGB.
      const candidate = colour(match.key)
      const deltas = [16, 8, 0].map((k) => ((candidate >> k) & 255) - ((seed.rgb >> k) & 255))
      if (Math.max(...deltas) - Math.min(...deltas) < 20) paint = match.key
    }
    if (!packed && paint === 0xff00ff) paint = 0xfe00ff
    used.add(paint)
    let next = seed,
      worst = 0
    for (const sample of samples) {
      const error = distance(sample.rgb, seed.rgb)
      if (error < sample.error) {
        sample.paint = paint
        sample.error = error
      }
      const cost = sample.error * sample.weight
      if (cost > worst) {
        worst = cost
        next = sample
      }
    }
    if (!worst) break
    seed = next
  }
  for (const sample of samples) result.set(sample.key, sample.paint)
  return result
}

export function imagePalette(image: Graphic) {
  const counts = new Map<number, number>()
  for (let i = 0; i < image.data.length; i += 4) {
    if (!image.data[i + 3]) continue
    const rgb = image.data.readUIntBE(i, 3)
    counts.set(rgb, (counts.get(rgb) ?? 0) + 1)
  }
  return counts
}

export function averageColour(image: Graphic) {
  let r = 0,
    g = 0,
    b = 0,
    n = 0
  for (let i = 0; i < image.data.length; i += 4) {
    const alpha = image.data[i + 3]
    r += image.data[i] * alpha
    g += image.data[i + 1] * alpha
    b += image.data[i + 2] * alpha
    n += alpha
  }
  check(n, 'No visible material colour')
  return hsl15(((Math.round(r / n) >> 3) << 10) | ((Math.round(g / n) >> 3) << 5) | (Math.round(b / n) >> 3))
}

// Keep the source material's hue. A project texture contributes only
// luminance variations, so a light material can also use a dark reference.
export function paintMaterial(hsl: number, side: number, texture?: Graphic): Graphic {
  const size = side * side
  const data = Buffer.alloc(size * 4)
  const rgb = rgbOf(hsl)
  const light = new Uint8Array(size)
  let total = 0,
    visible = 0
  if (texture) {
    check(
      texture.width === side && texture.height === side && texture.count === 1,
      'Invalid material reference',
    )
    for (let i = 0; i < size; i++) {
      const p = 4 * i
      if (!texture.data[p + 3]) continue
      light[i] = (2 * texture.data[p] + 3 * texture.data[p + 1] + texture.data[p + 2]) / 6
      total += light[i]
      visible++
    }
    check(visible, 'The style reference is entirely transparent')
  }
  const mean = total / (visible || 1)
  for (let i = 0; i < size; i++) {
    const diff = texture?.data[i * 4 + 3] ? Math.round((light[i] - mean) * 0.65) : 0
    for (let channel = 0; channel < 3; channel++) {
      const base = (rgb >> (16 - 8 * channel)) & 255
      data[i * 4 + channel] = Math.min(255, Math.max(0, base + diff))
    }
    data[i * 4 + 3] = 255
  }
  return { width: side, height: side, count: 1, data, reason: '' }
}

export function fitGraphic(source: Graphic, colours: number, reference: number[], side?: number) {
  const { count, data } = source
  const width = side ?? source.width,
    height = side ?? source.height
  check(width * height * count <= 524288, 'Sheet exceeds PNG dimensions')
  const pixels = Buffer.alloc(width * height * count * 4)
  let alpha = false
  for (let i = 0; i < count; i++) {
    const start = i * source.width * source.height * 4
    let max = 0
    for (let p = start + 3; p < start + source.width * source.height * 4; p += 4) {
      max = Math.max(max, data[p])
      if (data[p] && data[p] < 255) alpha = true
    }
    // Threshold each frame separately so a dim glow cannot disappear entirely.
    const threshold = Math.max(1, Math.round(max / 2))
    let left = width,
      top = height
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const u = Math.floor(((x + 0.5) * source.width) / width)
        const v = Math.floor(((y + 0.5) * source.height) / height)
        const p = start + (v * source.width + u) * 4
        if (data[p + 3] < threshold) continue
        left = Math.min(left, x)
        top = Math.min(top, y)
        const out = ((i * height + y) * width + x) * 4
        pixels.writeUIntBE(data.readUIntBE(p, 3), out, 3)
        pixels[out + 3] = 255
      }
    check(!max || left < width, 'A texture would lose all visible detail')
    check(!max || (left <= 255 && top <= 255), 'Sprite trim offset exceeds 255')
  }
  const image = { width, height, count, data: pixels, reason: '' }
  const counts = imagePalette(image)
  check(counts.size && counts.size <= 256, 'Invalid indexed graphic')
  const palette = paletteMap(counts, Math.min(254, colours), reference)
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i + 3]) pixels.writeUIntBE(palette.get(pixels.readUIntBE(i, 3))!, i, 3)
  return { image, alpha }
}
