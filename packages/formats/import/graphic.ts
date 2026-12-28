import { Reader as R } from '../../cache/container.ts'
import { check } from '../../cache/checks.ts'
import { layout } from '../pixels.ts'
import { hash } from 'node:crypto'
import { Jimp } from 'jimp'

export type Graphic = { width: number; height: number; count: number; data: Buffer; reason: string }

export function sheet(b: Buffer) {
  const count = b.readUInt16BE(b.length - 2)
  const at = b.length - 7 - count * 8
  check(count && at >= 0, 'Invalid sheet')
  const meta = new R(b.subarray(at))
  const width = meta.u16(),
    height = meta.u16(),
    size = meta.u8()
  check(width * height * count > 0 && width * height * count <= 4194304, 'Sprite dimensions')
  check(at >= size * 3 && count <= 4096, 'Invalid sprite palette')
  const dims = Array.from({ length: 4 }, () => Array.from({ length: count }, () => meta.u16()))
  const palette = new R(b.subarray(at - size * 3, at)),
    colours = [0xff00ff, ...Array.from({ length: size }, () => palette.u24() || 1)]
  const r = new R(b.subarray(0, at - size * 3))
  const data = Buffer.alloc(width * height * count * 4)
  let reason = ''
  const seen = new Set([0xff00ff])
  for (let i = 0; i < count; i++) {
    const [x, y, w, h] = dims.map((v) => v[i])
    check(x + w <= width && y + h <= height, 'Sprite bounds')
    if (x > 255 || y > 255) reason = 'Sprite trim offset exceeds 255'
    const flags = r.u8()
    check(flags < 4, 'Unsupported image flags')
    const idx = r.bytes(w * h),
      alpha = flags & 2 ? r.bytes(w * h) : null

    for (let j = 0; j < w * h; j++) {
      const k = flags & 1 ? (j % w) * h + Math.floor(j / w) : j,
        n = idx[k]
      check(n <= size, 'Invalid colour')
      const col = x + (j % w),
        row = y + Math.floor(j / w),
        p = ((i * height + row) * width + col) * 4
      const a = alpha ? alpha[k] : n ? 255 : 0
      if (!a) continue
      if (a !== 255 || colours[n] === 0xff00ff) reason = 'Alpha or visible transparency key'
      data.writeUIntBE(colours[n], p, 3)
      data[p + 3] = a
      seen.add(colours[n])
    }
  }
  r.end()
  if (seen.size > 255) reason = 'Palette exceeds 255 entries'
  return { width, height, count, data, reason }
}

export function legacySheet(bytes: Buffer, index: Buffer, end: number): Graphic {
  const pixels = new R(bytes),
    meta = new R(index.subarray(pixels.u16(), end))
  const width = meta.u16(),
    height = meta.u16(),
    n = meta.u8()
  check(n && width && height, 'Invalid legacy graphic')
  const palette = [0, ...Array.from({ length: n - 1 }, () => meta.u24())]
  const frames: Buffer[] = []
  while (meta.pos < meta.data.length) {
    const x = meta.u8(),
      y = meta.u8(),
      w = meta.u16(),
      h = meta.u16(),
      order = meta.u8()
    check(
      x + w <= width &&
        y + h <= height &&
        order <= 1 &&
        (frames.length + 1) * width * height <= 4194304 &&
        frames.length < 4096,
      'Invalid frame bounds',
    )
    const frame = Buffer.alloc(width * height * 4)
    for (let i = 0; i < w * h; i++) {
      const c = pixels.u8()
      check(c < n, 'Invalid palette index')
      if (c === 0) continue
      const col = order ? Math.floor(i / h) : i % w,
        row = order ? i % h : Math.floor(i / w)
      frame.writeUInt32BE(palette[c] * 256 + 255, ((y + row) * width + x + col) * 4)
    }
    frames.push(frame)
  }
  pixels.end()
  check(frames.length, 'No frames')
  return { width, height, count: frames.length, data: Buffer.concat(frames), reason: '' }
}

export function textureSource(bytes: Buffer) {
  const r = new R(bytes)
  r.u16()
  r.u8()
  check(r.u8() === 1, 'Layered texture')
  const sprite = r.u16()
  check(!r.i32() && !r.u8(), 'Tinted or animated texture')
  r.u8()
  r.end()
  return sprite
}

// Normalize to untrimmed RGBA frames, independent of the on-disk tiling.
export async function pngFrames(bytes: Buffer, meta?: string): Promise<Graphic> {
  const bitmap = (await Jimp.fromBuffer(bytes)).bitmap
  const { width, height, count, columns } = layout(bitmap.width, bitmap.height, meta)
  const data = Buffer.alloc(bitmap.data.length)
  let reason = ''
  for (let i = 0; i < count; i++) {
    let left = width,
      top = height
    for (let j = 0; j < height; j++) {
      const at = ((Math.floor(i / columns) * height + j) * bitmap.width + (i % columns) * width) * 4
      const base = (i * height + j) * width * 4
      bitmap.data.copy(data, base, at, at + width * 4)
      for (let x = 0; x < width; x++) {
        const p = base + x * 4
        if (!data[p + 3] || data.readUIntBE(p, 3) === 0xff00ff) data.writeUInt32BE(0, p)
        else {
          if (data[p + 3] !== 255) reason = 'Partial alpha'
          left = Math.min(left, x)
          top = Math.min(top, j)
        }
      }
    }
    if ((left !== width && left > 255) || (top !== height && top > 255))
      reason = 'Sprite trim offset exceeds 255'
  }
  return { data, width, height, count, reason }
}
export function imageInfo({ width, height, count, data, reason }: Graphic) {
  const palette = new Set([0])
  for (let i = 0; i < data.length; i += 4) {
    palette.add(data.readUInt32BE(i))
    if (palette.size > 255) {
      reason = 'Palette exceeds 255 entries'
      break
    }
  }
  let columns = Math.min(count, Math.floor(2048 / width))
  while (columns > 1 && count % columns) columns--
  if (!columns || width * height * count > 524288 || (count / columns) * height > 2048)
    reason = 'Sheet exceeds PNG dimensions'
  const digest = [width, height, count, hash('sha256', data)].join('/')
  return { width, height, count, columns, colors: palette.size, reason, digest }
}

export async function toPng(graphic: Graphic, columns = imageInfo(graphic).columns) {
  const { width, height, count, data } = graphic
  check(columns >= 1 && count % columns === 0 && width * height * count <= 524288, 'Invalid output sheet')
  const out = Buffer.alloc(data.length)
  for (let i = 0; i < count; i++)
    for (let y = 0; y < height; y++) {
      const start = (i * height + y) * width * 4
      const offset = ((Math.floor(i / columns) * height + y) * columns + (i % columns)) * width * 4
      data.copy(out, offset, start, start + width * 4)
    }
  for (let i = 0; i < out.length; i += 4) if (!out[i + 3]) out.writeUInt32BE(0xff00ffff, i)
  return new Jimp({ width: width * columns, height: (height * count) / columns, data: out }).getBuffer(
    'image/png',
  )
}

// Build 681 stores one presence byte per material, then columns for present
// entries only. Use the packed average colour without evaluating procedural
// shaders or assuming that a material ID is a sprite ID.
export function materialColours(data: Buffer) {
  const r = new R(data)
  const present = r.bytes(r.u16())
  check(
    present.every((n) => n <= 1),
    'Unknown material table flags',
  )
  const count = present.filter(Boolean).length
  check(data.length === 2 + present.length + 23 * count, 'Unknown material table layout')
  r.bytes(count * 7)
  const result = new Map<number, number>()
  for (const [id, flag] of present.entries()) if (flag) result.set(id, r.u16())
  return result
}

// Check the 681 graph envelope before offering an average-colour fallback.
// Three outputs select graph nodes. Never interpret unknown operations.
export function materialGraph(data: Buffer) {
  const nodes = data[0]
  return (
    nodes > 0 &&
    data.length >= 1 + 4 * nodes + 13 &&
    data[1] === 0 &&
    data.subarray(-13, -10).every((n) => n < nodes) &&
    data.subarray(-10, -6).every((n) => n <= 1)
  )
}

// The single-sprite material template in 681 starts with a sprite sampler
// (operation 39). Other graphs can still supply a material colour.
export function materialSprite(data: Buffer) {
  if (data.length !== 31 || !data.subarray(0, 6).equals(Buffer.of(3, 0, 39, 1, 1, 0))) return
  if (!data.subarray(8, 17).equals(Buffer.of(1, 0, 1, 0, 2, 0, 1, 1, 0))) return
  return data.readUInt16BE(6)
}

export function staticTexture(bytes: Buffer) {
  const r = new R(bytes)
  const average = r.u16()
  check(r.u8() <= 1, 'Unknown texture flag')
  const count = r.u8()
  check(count >= 1 && count <= 4, 'Invalid texture layers')
  const sprites = Array.from({ length: count }, () => r.u16())
  r.bytes((count - 1) * 2)
  const tints = sprites.map(() => r.i32())
  const direction = r.u8()
  check(direction <= 4, 'Unknown texture animation')
  r.u8()
  r.end()
  const reasons = []
  if (direction) reasons.push('Texture animation frozen')
  if (count > 1) reasons.push('Only the base texture layer is kept')
  if (tints.some(Boolean)) reasons.push('Texture tint approximated')
  return { average, sprite: sprites[0], tint: tints[0], reasons }
}

export function tintGraphic(source: Graphic, tint: number) {
  if (!tint) return source
  check(tint >>> 24 === 3, 'Unknown texture tint')
  const data = Buffer.from(source.data)
  for (let i = 0; i < data.length; i += 4) {
    const light = data[i]
    if (light !== data[i + 1] || light !== data[i + 2]) continue
    for (let channel = 0; channel < 3; channel++)
      data[i + channel] = (light * ((tint >> (16 - channel * 8)) & 255)) >> 8
  }
  return { ...source, data }
}
