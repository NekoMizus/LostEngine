import { integer } from './legacy.ts'

export const transparent = 0xff00ff
export type Pixels = { width: number; height: number; pixels: Uint32Array }
export type Layout = { width: number; height: number; columns: number; count: number }
export type Sheet = {
  symbol: string
  file: string
  version: string
  layout: Layout
  image: Pixels
  reason?: string
  id?: number
}
export type PalettePreview = {
  before: Pixels
  layout: Layout
  frame: number
  image: Pixels
  packed: Pixels
  colors: number
  packedColors: number
  changed: number
  neighbors: number[]
  lostTransparency: number
}

export function layout(width: number, height: number, metadata?: string): Layout {
  const row = metadata?.split(/\r?\n/, 1)[0].trim() ?? width + 'x' + height
  const match = /^(\d+)x(\d+)$/.exec(row)
  if (!match) throw Error('Unknown sheet layout. Expected widthxheight in the .opt file.')
  const w = +match[1],
    h = +match[2]
  if (!w || !h || width % w || height % h) throw Error('Invalid frame dimensions for this sheet.')
  const count = (width / w) * (height / h)
  integer(count, 1, 4096, 'Frame count')
  return { width: w, height: h, columns: width / w, count }
}

export function frameOffset(l: Layout, frame: number) {
  integer(frame, 0, l.count - 1, 'Frame')
  return { x: (frame % l.columns) * l.width, y: Math.floor(frame / l.columns) * l.height }
}

export function framePixels(sheet: Pixels, l: Layout, frame: number): Pixels {
  const { width, height } = l
  const { x, y } = frameOffset(l, frame)
  const pixels = new Uint32Array(width * height)
  for (let row = 0; row < height; row++) {
    const start = (row + y) * sheet.width + x
    pixels.set(sheet.pixels.subarray(start, start + width), row * width)
  }
  return { width, height, pixels }
}

export function replaceFrame(sheet: Pixels, l: Layout, frame: number, part: Pixels): Pixels {
  if (
    part.width !== l.width ||
    part.height !== l.height ||
    !(part.pixels instanceof Uint32Array) ||
    part.pixels.length !== l.width * l.height ||
    part.pixels.some((c) => c > 0xffffff)
  )
    throw Error('Choose a ' + l.width + ' × ' + l.height + ' pixel frame.')
  const { x, y } = frameOffset(l, frame)
  const pixels = sheet.pixels.slice()
  for (let row = 0; row < l.height; row++)
    pixels.set(part.pixels.subarray(row * l.width, (row + 1) * l.width), (y + row) * sheet.width + x)
  return { ...sheet, pixels }
}

// Work on one copied frame per stroke. Bresenham fills gaps between pointer events.
export function pencil(image: Pixels, from: number, to: number, color: number) {
  const { width, pixels } = image
  integer(from, 0, pixels.length - 1, 'First pixel')
  integer(to, 0, pixels.length - 1, 'Last pixel')
  let x = from % width,
    y = Math.floor(from / width)
  const x1 = to % width,
    y1 = Math.floor(to / width)
  const dx = Math.abs(x1 - x),
    dy = -Math.abs(y1 - y),
    sx = x < x1 ? 1 : -1,
    sy = y < y1 ? 1 : -1
  let error = dx + dy
  while (true) {
    pixels[x + y * width] = color
    if (x === x1 && y === y1) break
    const e = 2 * error
    if (e >= dy) {
      error += dy
      x += sx
    }
    if (e <= dx) {
      error += dx
      y += sy
    }
  }
}

export function flood(image: Pixels, start: number, color: number) {
  const { width, pixels } = image
  integer(start, 0, pixels.length - 1, 'Fill pixel')
  const before = pixels[start]
  if (before === color) return
  const stack = [start]
  pixels[start] = color
  function add(i: number) {
    if (pixels[i] !== before) return
    pixels[i] = color
    stack.push(i)
  }
  while (stack.length) {
    const i = stack.pop()!
    if (i % width) add(i - 1)
    if (i % width < width - 1) add(i + 1)
    add(i - width)
    add(i + width)
  }
}

// Keep transparency separate. Reusing a packed palette prevents a replacement
// frame from shifting the colors of any of its neighbors.
export function matchPalette(part: Pixels, original: Pixels): Pixels {
  const colors = new Set(original.pixels)
  colors.delete(transparent)
  if (!colors.size || colors.size > 254)
    throw Error('Choose an original palette with 1 to 254 opaque colors.')
  const cache = new Map<number, number>()
  for (const c of colors) cache.set(c, c)
  cache.set(transparent, transparent)
  const pixels = part.pixels.map((c) => {
    const match = cache.get(c)
    if (match !== undefined) return match
    let best = 0,
      distance = Infinity
    for (const target of colors) {
      const r = (c >> 16) - (target >> 16),
        g = ((c >> 8) & 255) - ((target >> 8) & 255),
        b = (c & 255) - (target & 255)
      const d = r * r + g * g + b * b
      if (d < distance) {
        distance = d
        best = target
      }
    }
    cache.set(c, best)
    return best
  })
  return { ...part, pixels }
}

export function graphic(value?: string) {
  const m = value && /^([\w-]+)\s*,\s*(\d+)$/.exec(value.trim())
  if (m) return { symbol: m[1], frame: Number(m[2]) }
}
