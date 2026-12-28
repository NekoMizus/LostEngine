import { Jimp } from 'jimp'
import { check } from '../../cache/checks.ts'
import type { Graphic } from './graphic.ts'

export const fontNames = ['p11', 'p12', 'q8', 'b12', 'p11_full', 'p12_full', 'q8_full', 'b12_full']
export const titleNames = ['logo', 'titlebutton', 'titlebox', 'runes']

// JS5 crops the common font canvas to the largest glyph. Content lays
// out the same 256 slots on 20 × 20 cells. Preserve offsets and order.
export function fontCells(image: Graphic): Graphic {
  const { width, height, count } = image
  if (count !== 256 || width > 20 || height > 20) return image
  const data = Buffer.alloc(count * 20 * 20 * 4)
  for (let i = 0; i < count; i++) {
    for (let row = 0; row < height; row++) {
      const start = (i * height + row) * width * 4
      image.data.copy(data, (i * 20 + row) * 20 * 4, start, start + width * 4)
    }
  }
  return { ...image, width: 20, height: 20, data }
}

export async function jpeg(bytes: Buffer): Promise<Graphic> {
  check(
    bytes.length <= 1024 * 1024 &&
      bytes.readUInt16BE() === 0xffd8 &&
      bytes.readUInt16BE(bytes.length - 2) === 0xffd9,
    'Expected a JPEG title background',
  )
  const { bitmap } = await Jimp.fromBuffer(bytes, {
    'image/jpeg': { maxResolutionInMP: 1, maxMemoryUsageInMB: 32, tolerantDecoding: false },
  })
  const { width, height, data } = bitmap
  check(width * height <= 524288 && width <= 2048 && height <= 2048, 'Title background too large')
  return { width, height, count: 1, data: Buffer.from(data), reason: '' }
}

// The client reads regions of the game frame as separate JAG members.
// Reassemble only a complete layout with exactly the expected dimensions.
type Layout = [string, number, number, number, number][]
const classic: Layout = [
  ['backbase1', 0, 453, 496, 50],
  ['backbase2', 496, 466, 269, 37],
  ['backhmid1', 516, 160, 249, 45],
  ['backhmid2', 0, 338, 553, 19],
  ['backleft1', 0, 4, 4, 334],
  ['backleft2', 0, 357, 17, 96],
  ['backright1', 722, 4, 43, 156],
  ['backright2', 743, 205, 22, 261],
  ['backtop1', 0, 0, 765, 4],
  ['backvmid1', 516, 4, 34, 156],
  ['backvmid2', 516, 205, 37, 133],
  ['backvmid3', 496, 357, 57, 109],
]
const original: Layout = [
  ['backbase1', 0, 471, 501, 61],
  ['backbase2', 501, 492, 288, 40],
  ['backhmid1', 520, 165, 269, 66],
  ['backhmid2', 0, 345, 562, 30],
  ['backleft1', 0, 11, 8, 334],
  ['backleft2', 0, 375, 22, 96],
  ['backright1', 729, 5, 60, 166],
  ['backright2', 752, 231, 37, 261],
  ['backtop1', 0, 0, 561, 11],
  ['backtop2', 561, 0, 228, 5],
  ['backvmid1', 520, 11, 41, 154],
  ['backvmid2', 520, 231, 42, 114],
  ['backvmid3', 501, 375, 61, 117],
]
export function frameCount(width: number) {
  return width === 789 ? original.length : classic.length
}
export const framePieces = original.map(([name]) => name)
export function gameFrame(pieces: Map<string, Graphic>): Graphic {
  const early = pieces.has('backtop2')
  const width = early ? 789 : 765,
    height = early ? 532 : 503
  const data = Buffer.alloc(width * height * 4)
  for (const [name, x, y, w, h] of early ? original : classic) {
    const g = pieces.get(name)
    check(
      g && g.width === w && g.height === h && g.count === 1,
      'Missing or incompatible game frame piece · ' + name,
    )
    for (let row = 0; row < h; row++)
      g.data.copy(data, ((y + row) * width + x) * 4, row * w * 4, (row + 1) * w * 4)
  }
  return { width, height, data, count: 1, reason: '' }
}
