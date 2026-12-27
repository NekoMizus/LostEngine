import { encodeSet } from '../packages/formats/animation.ts'
import { encodeMesh, type Mesh } from '../packages/formats/mesh.ts'

export const arm: Mesh = {
  vertices: [
    [0, 0, 0],
    [128, 0, 0],
    [128, 32, 0],
    [0, 32, 0],
  ],
  faces: [
    { a: 0, b: 1, c: 2, colour: 5917 },
    { a: 0, b: 2, c: 3, colour: 543 },
  ],
  priority: 7,
}

export const foot = encodeMesh(
  {
    ...arm,
    vertices: [
      [64, 0, 0],
      [16, 0, 0],
      [16, -48, 0],
      [64, -48, 0],
    ],
  },
  undefined,
  [0, 255, 255, 255],
)

export const hinge = encodeSet({
  skeleton: [
    { type: 0, labels: Uint8Array.of(0) },
    { type: 2, labels: Uint8Array.of(1, 2) },
    { type: 1, labels: Uint8Array.of(0) },
    { type: 3, labels: Uint8Array.of(3) },
  ],
  frames: [
    {
      id: 11229,
      delay: 5,
      masks: [0, 4],
      values: [
        [0, 0, 0],
        [0, 0, 64],
      ],
    },
    {
      id: 11230,
      delay: 5,
      masks: [0, 0, 1],
      values: [
        [0, 0, 0],
        [0, 0, 0],
        [32, 0, 0],
      ],
    },
  ],
})
