import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { crc32, inflateSync } from 'node:zlib'
import { Jimp } from 'jimp'
import { assetLimit } from '../formats/legacy.ts'
import {
  framePixels,
  layout,
  replaceFrame,
  transparent,
  type Pixels,
  type Sheet,
  type PalettePreview,
} from '../formats/pixels.ts'
import type { ImageKind, PixelDraft } from './art.ts'
import { filePath, readAsset, readText, walk } from './files.ts'
import { idMap } from '../packer/build.ts'

const single = new Set([
  'mapback',
  'chatback',
  'invback',
  'prayerglow',
  'compass',
  'tradebacking',
  'redstone1',
  'redstone2',
  'redstone3',
  'leftarrow',
  'rightarrow',
  'mapedge',
])
const tiled = new Set(
  'magicon magicoff prayeron prayeroff wornicons sideicons miscgraphics miscgraphics2 miscgraphics3 staticons staticons2 combaticons combaticons2 combaticons3 combatboxes headicons hitmarks cross mapdots sworddecor steelborder steelborder2 scrollbar mapscene mapfunction magicon2 magicoff2 gnomeball_buttons mapmarker mod_icons'.split(
    ' ',
  ),
)

// Bound texture previews before passing any source image to the renderer.
export function pngSize(bytes: Buffer) {
  if (
    bytes.length > assetLimit ||
    bytes.length < 45 ||
    bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('latin1', 12, 16) !== 'IHDR'
  )
    throw Error('Expected a PNG of at most 1 MiB.')
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20)
  if (!width || !height || width > 2048 || height > 2048 || width * height > 524288)
    throw Error('PNG dimensions exceed the editor limit.')
  return { width, height }
}

// Validate chunk boundaries and maximum DEFLATE output before invoking Jimp.
export function checkPng(bytes: Buffer) {
  const { width, height } = pngSize(bytes)
  const depth = bytes[24],
    color = bytes[25]
  const channels = [1, 0, 3, 1, 2, 0, 4][color]
  if (
    !channels ||
    ![1, 2, 4, 8, 16].includes(depth) ||
    (depth < 8 && channels > 1) ||
    (color === 3 && depth === 16) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]
  )
    throw Error('Use a non-interlaced PNG.')
  const data: Buffer[] = []
  let end = false,
    palette = false,
    previous = ''
  for (let i = 8; i < bytes.length;) {
    if (bytes.length - i < 12) throw Error('Truncated PNG chunk.')
    const length = bytes.readUInt32BE(i),
      type = bytes.toString('latin1', i + 4, i + 8)
    const next = i + length + 12
    if (
      next > bytes.length ||
      end ||
      (type === 'IHDR' && i !== 8) ||
      type === 'acTL' ||
      (type === 'IDAT' && data.length && previous !== 'IDAT') ||
      crc32(bytes.subarray(i + 4, next - 4)) !== bytes.readUInt32BE(next - 4)
    )
      throw Error('Invalid PNG chunk.')
    if (type === 'PLTE') {
      if (
        palette ||
        data.length ||
        color === 0 ||
        color === 4 ||
        !length ||
        length % 3 ||
        length > 768 ||
        (color === 3 && length > 3 * (1 << depth))
      )
        throw Error('Invalid PNG palette.')
      palette = true
    }
    if (type === 'IDAT') data.push(bytes.subarray(i + 8, next - 4))
    if (type === 'IEND' && !length) end = true
    previous = type
    i = next
  }
  const size = height * (1 + Math.ceil((width * depth * channels) / 8))
  if (
    !end ||
    !data.length ||
    (color === 3 && !palette) ||
    inflateSync(Buffer.concat(data), { maxOutputLength: size }).length !== size
  )
    throw Error('Invalid PNG pixel stream.')
}

type Bitmap = { width: number; height: number; data: Uint8Array }
function rgb({ width, height, data }: Bitmap, importing = false): Pixels {
  const pixels = new Uint32Array(width * height)
  for (let i = 0; i < pixels.length; i++) {
    const p = i * 4
    if (importing && data[p + 3] !== 0 && data[p + 3] !== 255)
      throw Error('Use fully opaque or transparent pixels. The client has no partial alpha.')
    pixels[i] = importing && !data[p + 3] ? transparent : (data[p] << 16) | (data[p + 1] << 8) | data[p + 2]
  }
  return { width, height, pixels }
}

export async function replacement(bytes: Buffer) {
  checkPng(bytes)
  return rgb((await Jimp.fromBuffer(bytes)).bitmap, true)
}

export function sprites(root: string) {
  return walk(root, 'sprites')
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((file) => {
      const symbol = path.basename(file, '.png')
      return {
        symbol,
        file,
        reason:
          file !== 'sprites/' + symbol + '.png'
            ? 'Nested graphic'
            : symbol === 'back'
              ? 'Split background'
              : !single.has(symbol) && !tiled.has(symbol)
                ? 'Unknown media name'
                : '',
      }
    })
}

function colors(image: Pixels) {
  return new Set(image.pixels).add(transparent).size
}

export async function loadSheet(root: string, kind: ImageKind, symbol: string) {
  if (!['sprite', 'texture'].includes(kind) || typeof symbol !== 'string' || !/^[\w-]+$/.test(symbol))
    throw Error('Invalid image symbol.')
  const dir = kind + 's',
    file = dir + '/' + symbol + '.png'
  const meta = dir + '/meta/' + symbol + '.opt'
  const metadata = fs.existsSync(path.join(root, meta)) ? readText(root, meta) : undefined
  const id = kind === 'texture' ? idMap(root, 'texture').get(symbol) : undefined
  if (kind === 'texture' && (id === undefined || id < 0 || id >= 50))
    throw Error('Expected a registered texture with ID 0–49.')
  const bytes = readAsset(filePath(root, file))
  checkPng(bytes)
  const png = await Jimp.fromBuffer(bytes)
  const image = rgb(png.bitmap)
  const version = createHash('sha256')
    .update(bytes)
    .update(JSON.stringify([file, id, metadata]))
    .digest('hex')
  let reason = ''
  if (kind === 'sprite') {
    const matches = sprites(root).filter((s) => s.symbol === symbol)
    reason = matches.length === 1 ? matches[0].reason : 'Ambiguous media name'
    if (tiled.has(symbol) && metadata === undefined) reason = 'Missing frame metadata'
  }
  let grid = layout(image.width, image.height)
  try {
    grid = layout(image.width, image.height, metadata)
  } catch (e) {
    reason = (e as Error).message
  }
  if (kind === 'sprite' && single.has(symbol) && grid.count !== 1)
    reason = 'Expected one image for this sprite'
  if (
    kind === 'texture' &&
    (grid.count !== 1 || image.width !== image.height || ![64, 128].includes(image.width))
  )
    reason = 'Expected a 64 or 128 pixel square texture'
  const sheet: Sheet = { symbol, id, file, version, layout: grid, image, reason }
  return { sheet, png, bytes, meta, metadata }
}

export async function preparePixels(root: string, draft: PixelDraft) {
  const { sheet, png, bytes, meta, metadata } = await loadSheet(root, draft.kind, draft.symbol)
  if (sheet.reason) throw Error(sheet.reason)
  if (sheet.version !== draft.version)
    throw Error(sheet.file + ' changed outside LostEngine. Reopen this image.')
  const { image: before, layout: l, file } = sheet
  const image = replaceFrame(before, l, draft.frame, draft.part)
  const paletteBefore = colors(before)
  const pack = (bitmap: typeof png, count: number) => {
    if (count <= 255) return rgb(bitmap.bitmap)
    // Jimp's quantizer reads the entire backing ArrayBuffer. clone() can put
    // small images in a shared Node buffer pool, so allocate exact-size RGBA.
    const copy = new Jimp({ width: bitmap.width, height: bitmap.height })
    copy.bitmap.data.set(bitmap.bitmap.data)
    return rgb(copy.quantize({ colors: 255 }).bitmap)
  }
  const original = pack(png, paletteBefore)
  let changed = 0
  const data = png.bitmap.data
  image.pixels.forEach((color, i) => {
    if (color === before.pixels[i]) return
    changed++
    data.writeUInt32BE(((color << 8) | 255) >>> 0, i * 4)
  })
  if (!changed) throw Error('No pixels changed.')
  const count = colors(image),
    packed = pack(png, count),
    neighbors = new Set<number>()
  // The packer trims empty edges, then stores each leading offset in one byte.
  if (l.width > 256 || l.height > 256) {
    for (let frame = 0; frame < l.count; frame++) {
      const { pixels } = framePixels(packed, l, frame)
      const first = pixels.findIndex((c) => c !== transparent)
      if (first < 0) continue
      if (first >= l.width * 256 || !pixels.some((c, i) => c !== transparent && i % l.width < 256))
        throw Error('Frame ' + frame + ' has a packed offset above 255 pixels.')
    }
  }
  let lostTransparency = 0
  packed.pixels.forEach((color, i) => {
    if ((color === transparent) !== (image.pixels[i] === transparent)) lostTransparency++
    if (color === original.pixels[i]) return
    const frame = Math.floor(i / image.width / l.height) * l.columns + Math.floor((i % image.width) / l.width)
    if (frame !== draft.frame) neighbors.add(frame)
  })
  const preview: PalettePreview = {
    image,
    before,
    layout: l,
    frame: draft.frame,
    packed,
    colors: count,
    packedColors: colors(packed),
    changed,
    neighbors: [...neighbors],
    lostTransparency,
  }
  const after = await png.getBuffer('image/png')
  checkPng(after)
  return { asset: { file, before: bytes, after }, sheet, preview, meta, metadata }
}
