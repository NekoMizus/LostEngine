import { encodeMesh, parseObj, type Vector } from '../packages/formats/mesh.ts'
import { ob2 } from '../packages/formats/import/model.ts'
import { pyramid } from './art-fixtures.ts'
import { sampleCache } from './cache-fixture.ts'

// Version 15 coordinates use quarter units. Two small deltas in succession
// distinguish absolute rounding from rounding every delta independently.
export function hdModel(options: { material?: number; effects?: boolean; precise?: boolean } = {}) {
  const mesh = parseObj(pyramid)
  mesh.vertices = mesh.vertices.map(
    (v, i) => v.map((x, j) => 4 * x + (j === 0 && !options.precise ? i : 0)) as Vector,
  )
  const b = Buffer.from(
    encodeMesh(
      mesh,
      undefined,
      mesh.vertices.map(() => 1),
    ),
  )
  const h = b.subarray(-18)
  const n = h.readUInt16BE(),
    f = h.readUInt16BE(2)
  const start = 2 * n + f + h.readUInt16BE(16)
  const ids = Buffer.alloc(options.material === undefined ? 0 : f * 2)
  if (options.material !== undefined) ids.writeUInt16BE(options.material + 1)
  h[5] = 8 + (options.effects ? 6 : 0)
  return Buffer.concat([
    b.subarray(0, start),
    ids,
    b.subarray(start, -18),
    options.effects ? Buffer.of(1, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0) : Buffer.alloc(0),
    Buffer.of(15),
    h.subarray(0, 9),
    Buffer.of(Number(!!ids.length)),
    h.subarray(9),
    Buffer.of(0, 0, 255, 255),
  ])
}

export function compactModel(material: number) {
  const { bytes } = ob2(hdModel({ material, precise: true }), '681')
  const labelCount = bytes.readUInt16BE(bytes.length - 18)
  return Buffer.concat([
    bytes.subarray(0, -8),
    Buffer.of(0),
    bytes.subarray(-8),
    Buffer.of(labelCount >> 8, labelCount, 255, 254),
  ])
}

export const hdSprite = Buffer.of(
  2,
  1,
  2,
  1,
  180,
  255,
  30,
  0xff,
  0,
  0xff,
  0x44,
  0x55,
  0x66,
  0,
  3,
  0,
  1,
  2,
  0,
  0,
  0,
  0,
  0,
  3,
  0,
  1,
  0,
  1,
)
export const materialTable = Buffer.concat([
  Buffer.of(0, 1, 1),
  Buffer.alloc(7),
  Buffer.of(0x21, 0x3f),
  Buffer.alloc(14),
])

export function hdCache(root: string) {
  sampleCache(root, false, {
    0: [Buffer.of(1, 0, 0, 1, 9, 69), Buffer.of(1, 0, 1, 1, 7, 80, 81, 82)],
    1: [Buffer.of(1, 1, 0, 255, 255, 1, 1), Buffer.of(1, 7, 0, 255, 255, 1, 1)],
    7: [
      hdModel({ material: 0, effects: true }),
      hdModel({ precise: true }),
      hdModel({ material: 42 }),
      Buffer.of(1, 2, 3),
      hdModel(),
    ],
    8: [hdSprite],
    9: [Buffer.of(0)],
    18: [Buffer.of(1, 1, 0, 4, 13, 0, 128, 0)],
    19: [Buffer.of(1, 0, 4, 96, 1, 0)],
    20: [Buffer.of(1, 0, 1, 0, 3, 0, 0, 0, 0, 0), Buffer.of(1, 0, 1, 0, 2, 0, 0, 0, 1, 0)],
    26: [materialTable],
  })
}
