import { expect, it } from 'vitest'
import { parseObj, encodeMesh, type Vector, type Triangle } from '../packages/formats/mesh.ts'
import { decodeModel } from '../packages/formats/model.ts'
import { hsl15 } from '../packages/formats/colour.ts'
import { inspectModel, ob2 } from '../packages/formats/import/model.ts'
import { fitModel } from '../packages/formats/import/simplify.ts'
import { distance, fitGraphic, imagePalette, rgbOf } from '../packages/formats/import/palette.ts'
import { materialColours, staticTexture, tintGraphic } from '../packages/formats/import/graphic.ts'
import { fitMotion, js5Frame, setBytes } from '../packages/formats/import/animation.ts'
import { config } from '../packages/formats/import/config.ts'
import { pose, readSet } from '../packages/formats/animation.ts'
import { pyramid } from './art-fixtures.ts'
import { hdModel, materialTable } from './hd-fixture.ts'

const style = { faces: 60, colours: 5, palette: [], flat: 0 }
const noMaterial = () => {
  throw Error('unexpected material')
}

it.each(['468', '500'])(
  'allows oversize classic-layout JS5 meshes only through preview and conversion on %s',
  (profile) => {
    const original = Buffer.from(encodeMesh(parseObj(pyramid)))
    const padded = Buffer.concat([original.subarray(0, 5), Buffer.alloc(4097 - 5), original.subarray(5)])
    padded.writeUInt16BE(4097, padded.length - 18)
    const source = ob2(padded, profile)
    expect(() => inspectModel(source.bytes)).toThrow(/Geometry buffer/)
    expect(inspectModel(source.bytes, true).vertices).toBe(4097)
    const result = fitModel(source.bytes, source.features!, style, new Set(), noMaterial)
    expect(inspectModel(result.bytes).vertices).toBe(5)
    expect(ob2(original, profile).features).toBeUndefined()
  },
)

it('retains vertical wearable offsets and approximates only the replacement colour', () => {
  const wear = Buffer.of(23, 0, 5, 125, 2, 254, 7, 0)
  expect(() => config('obj', wear, '681')).toThrow(/wearable offsets/)
  const losses = new Set<string>()
  const result = config('obj', wear, '681', new Map(), losses)
  expect(result.fields.manwear).toBe('5,-2')
  expect(result.metadata?.['manwear offset']).toBe('2, -2, 7')
  expect([...losses][0]).toContain('vertical')
  const recolour = Buffer.of(1, 0, 5, 40, 1, 0, 0, 0xff, 0xfe, 0)
  expect(config('spotanim', recolour, '681', new Map(), losses).fields.recol1s).toBe('0')
  expect(losses.size).toBe(2)
  recolour.writeUInt16BE(65534, 5)
  expect(() => config('spotanim', recolour, '681', new Map(), losses)).toThrow(/Unrepresentable/)
})

it('chooses the closest displayed replacement paint and respects the direct-colour threshold', () => {
  const src = hsl15(95)
  const dest = 34199
  const data = Buffer.of(40, 1, src >> 8, src, dest >> 8, dest, 0)
  const fields = config('obj', data, '681', new Map(), new Set()).fields
  const a = +fields.recol1s,
    b = +fields.recol1d
  expect(a >= 100 || b >= 100).toBe(true)
  expect(hsl15(a)).toBe(src)
  let best = Infinity
  for (let i = 0; i < 32768; i++) best = Math.min(best, distance(rgbOf(hsl15(i)), rgbOf(dest)))
  expect(distance(rgbOf(hsl15(b)), rgbOf(dest))).toBe(best)
  data.writeUInt16BE(0, 4)
  const dark = config('obj', data, '681', new Map(), new Set()).fields
  expect(+dark.recol1s >= 100 || +dark.recol1d >= 100).toBe(true)
  expect(hsl15(+dark.recol1s)).toBe(src)
  expect(config('obj', Buffer.of(40, 1, 0, 4, 0, 5, 0), '681').fields).toMatchObject({
    recol1s: '4',
    recol1d: '5',
  })
})

it('shows sub-table turns on the source rig and rounds signed half steps symmetrically', () => {
  const preview: number[] = []
  const frame = js5Frame(
    Buffer.of(1, 0, 0, 1, 7, 72, 56, 65),
    new Map([[0, Buffer.of(1, 2, 1, 1)]]),
    0,
    '681',
    new Set(),
    preview,
  )
  expect(preview).toEqual([0, 0.5, 1, -0.5, 2, 1 / 16])
  expect(readSet(setBytes([frame])).frames[0].values).toEqual([[1, -1, 0]])
  const model = decodeModel(ob2(hdModel(), '681').bytes)
  const [turned] = pose([model], {
    id: 0,
    delay: 1,
    steps: [{ type: 2, labels: Uint8Array.of(1), values: [0, 0, preview[5]] }],
  })
  expect(turned.vertices[4][0]).not.toBe(model.vertices[4][0])
})

it('rounds rotation symmetrically without dropping tiny motions, alpha, positions or timing', () => {
  const bytes = setBytes([
    {
      id: 3,
      delay: 6,
      base: Buffer.of(3, 2, 1, 5, 1, 1, 1, 2, 1, 3),
      mask: Buffer.of(7, 1, 2),
      values: Buffer.of(69, 59, 65, 70, 74),
    },
  ])
  expect(fitMotion(bytes, 1)).toBe(bytes)
  const out = readSet(fitMotion(bytes, 4))
  expect(out.frames[0]).toEqual({
    id: 3,
    delay: 6,
    masks: [7, 1, 2],
    values: [
      [4, -4, 1],
      [6, 0, 0],
      [0, 10, 0],
    ],
  })
})

it('decimates broad surfaces deterministically, preserving extrema, labels and small markings', () => {
  const vertices: Vector[] = [],
    faces: Triangle[] = [],
    labels: number[] = []
  for (let y = 0; y < 14; y++)
    for (let x = 0; x < 14; x++) {
      vertices.push([x * 4, y * 4, 0])
      labels.push(x < 7 ? 0 : 1)
      if (!x || !y) continue
      const n = vertices.length - 1
      const colour = 5000 + ((x + y) % 5)
      faces.push(
        { a: n - 15, b: n - 14, c: n, colour: x === 4 && y === 5 ? 31111 : colour },
        { a: n, b: n - 1, c: n - 15, colour },
      )
    }
  const raw = Buffer.from(encodeMesh({ vertices, faces, priority: 8 }, undefined, labels))
  const convert = () => fitModel(raw, { reasons: [] }, style, new Set([31111]), noMaterial)
  const first = convert()
  expect(first.bytes).toEqual(convert().bytes)
  const result = decodeModel(first.bytes)
  expect(result.faces.length).toBeLessThan(faces.length / 2)
  expect(result.faces.some((f) => f.colour === 31111)).toBe(true)
  expect(first.bytes.at(-12)).toBe(8)
  for (const i of [0, 1]) {
    const coordinates = result.vertices.map((v) => v[i] * 128)
    expect([Math.abs(Math.min(...coordinates)), Math.max(...coordinates)]).toEqual([0, 52])
  }
  for (const [i, v] of result.vertices.entries()) expect(result.labels[i]).toBe(v[0] * 128 < 28 ? 0 : 1)
  for (const f of result.faces) {
    const [a, b, c] = [f.a, f.b, f.c].map((n) => result.vertices[n])
    expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeGreaterThan(0)
  }
})

it('keeps the corners of thin rails even under a very low face budget', () => {
  const vertices: Vector[] = [],
    faces: Triangle[] = []
  for (const x of [0, 18, 36]) {
    const start = vertices.length
    for (const y of [0, 50]) vertices.push([x, y, 0], [x + 4, y, 4], [x, y, 8], [x - 4, y, 4])
    for (const [a, b, c, d] of [
      [3, 2, 1, 0],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ]) {
      faces.push(
        { a: start + a, b: start + b, c: start + c, colour: 128 },
        { a: start + a, b: start + c, c: start + d, colour: 128 },
      )
    }
  }
  const bytes = Buffer.from(encodeMesh({ vertices, faces, priority: 0 }))
  const out = fitModel(bytes, { reasons: [] }, { ...style, faces: 4 }, new Set(), noMaterial)
  expect(decodeModel(out.bytes).vertices).toEqual(decodeModel(bytes).vertices)
})

it('retains per-face priorities, animation groups and alpha after dropping a modern stream', () => {
  const data = Buffer.from(encodeMesh(parseObj(pyramid)))
  const footer = data.subarray(-18)
  const n = footer.readUInt16BE(),
    f = footer.readUInt16BE(2)
  const priorities = Buffer.from([5, 4, 3, 2, 1, 0])
  const groups = Buffer.from([7, 5, 4, 3, 1, 7])
  const alpha = Buffer.from([20, 0, 0, 0, 10, 100])
  footer[6] = 255
  footer[7] = footer[8] = 1
  const streams = Buffer.concat([data.subarray(0, n + f), priorities, groups, alpha, data.subarray(n + f)])
  const { bytes } = fitModel(streams, { reasons: [] }, style, new Set(), noMaterial)
  expect(inspectModel(bytes).faces).toBe(f)
  expect(bytes.subarray(n + f, n + f * 3)).toEqual(Buffer.concat([priorities, groups]))
  expect(decodeModel(bytes).faces.map((f) => f.alpha)).toEqual([...alpha])
})

it('uses an unambiguous dominant bone and rejects truncated, tied and weak vertex weights', () => {
  const raw = Buffer.from(encodeMesh(parseObj(pyramid)))
  const weights = Buffer.concat(Array.from({ length: 5 }, () => Buffer.of(2, 2, 34, 4, 221)))
  const compact = Buffer.concat([
    raw.subarray(0, 11),
    weights,
    raw.subarray(11, -8),
    Buffer.of(1),
    raw.subarray(-8),
    Buffer.of(0, weights.length, 255, 254),
  ])
  const parsed = ob2(compact, 'os217')
  expect(parsed.features?.weights).toEqual(weights)
  const convert = (data: Buffer) =>
    fitModel(parsed.bytes, { reasons: [], weights: data }, style, new Set(), noMaterial)
  expect([...decodeModel(convert(weights).bytes).labels]).toEqual([4, 4, 4, 4, 4])
  expect(() => convert(weights.subarray(0, -1))).toThrow()
  for (const vertex of [Buffer.of(2, 3, 127, 4, 127), Buffer.of(3, 3, 91, 4, 76, 5, 88)])
    expect(() => convert(Buffer.concat([vertex, weights.subarray(5)]))).toThrow(/dominant/)
})

it('keeps the source paint on textured faces, rejects incomplete effects and observes material table bounds', () => {
  const bytes = hdModel({ material: 0, effects: true })
  const parsed = ob2(bytes, '681')
  const original = parsed.features!.tints!.readUInt16BE(0)
  const { bytes: out } = fitModel(parsed.bytes, parsed.features!, style, new Set(), () => 0x0048)
  expect(decodeModel(out).faces[0].colour >> 10).toBe(original >> 10)
  expect(inspectModel(out).materials).toEqual([])
  expect(materialColours(materialTable).get(0)).toBe(0x213f)
  expect(() => materialColours(materialTable.subarray(0, -1))).toThrow(/layout/)
  expect(() => ob2(Buffer.concat([bytes.subarray(0, -25), bytes.subarray(-24)]), '681')).toThrow()
})

it('preserves frame origins, makes transparency binary and never emits visible magenta', () => {
  const data = Buffer.alloc(256 * 2 * 4)
  for (let i = 0; i < 255; i++) data.writeUInt32BE(i * 0x010101 * 256 + 255, i * 4)
  data.writeUInt32BE(0xff00ff44, (256 + 10) * 4)
  data.writeUInt32BE(0xff00ff01, (256 + 11) * 4)
  const original = { width: 16, height: 16, count: 2, data, reason: 'Partial alpha' }
  const { image, alpha } = fitGraphic(original, 16, [0xff00ff, 0x111111])
  expect(alpha).toBe(true)
  expect(image.data[(256 + 10) * 4 + 3]).toBe(255)
  expect(image.data[(256 + 11) * 4 + 3]).toBe(0)
  expect(imagePalette(image).has(0xff00ff)).toBe(false)
  expect(imagePalette(image).size).toBeLessThanOrEqual(16)
  expect(original.data[(256 + 10) * 4 + 3]).toBe(68)
  expect(rgbOf(0)).toBe(0)
})

it('resamples only a square texture and reports frozen animation, tint and 500 motion losses', () => {
  const texture = staticTexture(Buffer.of(0, 21, 0, 1, 0, 8, 3, 255, 128, 0, 2, 1))
  expect(texture.reasons).toHaveLength(2)
  const tinted = tintGraphic(
    { width: 1, height: 1, count: 1, reason: '', data: Buffer.of(160, 160, 160, 255) },
    texture.tint,
  )
  const { image } = fitGraphic(tinted, 8, [], 64)
  expect(image.width).toBe(64)
  expect(image.data.subarray(0, 4)).toEqual(Buffer.of(159, 80, 0, 255))
  const losses = new Set<string>()
  const frame = js5Frame(
    Buffer.of(0, 1, 1, 9, 0xc4, 0x20),
    new Map([[1, Buffer.of(1, 2, 1, 0)]]),
    1,
    '500',
    losses,
  )
  expect(frame.mask).toEqual(Buffer.of(1))
  expect(frame.values).toEqual(Buffer.of(97))
  expect(losses.size).toBe(2)
  expect(() =>
    js5Frame(Buffer.of(0, 1, 1, 33, 64), new Map([[1, Buffer.of(1, 2, 1, 0)]]), 1, '500', losses),
  ).toThrow(/flags/)
})
