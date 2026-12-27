export const pyramid = [
  'mtllib ignored.mtl',
  'o Pyramid',
  'v -0.5 0 -0.5',
  'v 0.5 0 -0.5',
  'v 0.5 0 0.5',
  'v -0.5 0 0.5',
  'v 0 1 0',
  'f 1 5 2',
  'f -4 -1 -3',
  'f 3 5 4',
  'f 4 5 1',
  'f 1 2 3',
  'f 1 3 4',
].join('\n')

// One short sine pulse and nine absent tones.
export function pulse() {
  const envelope = (hz: number, peak: number) => [
    2,
    0,
    0,
    hz >> 8,
    hz & 255,
    0,
    0,
    hz >> 8,
    hz & 255,
    2,
    0,
    0,
    peak >> 8,
    peak & 255,
    255,
    255,
    0,
    0,
  ]
  return new Uint8Array([
    ...envelope(440, 0),
    ...envelope(0, 28000),
    0,
    0,
    0,
    80,
    64,
    0,
    0,
    0,
    0,
    0,
    180,
    0,
    0,
    0,
    ...Array(9).fill(0),
    0,
    0,
    0,
    0,
  ])
}

export function silentMidi() {
  // PPQN 96 and one quarter note of silence at the default tempo.
  return new Uint8Array([
    77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, 4, 96, 255, 47, 0,
  ])
}
