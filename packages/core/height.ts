function noise(x: number, y: number) {
  const k = x + y * 57,
    n = (k << 13) ^ k
  return ((Math.imul(n, Math.imul(Math.imul(n, n), 15731) + 789221) + 1376312589) >> 19) & 255
}
function smooth(x: number, z: number) {
  const corners = noise(x - 1, z - 1) + noise(x - 1, z + 1) + noise(x + 1, z - 1) + noise(x + 1, z + 1)
  const edges = noise(x - 1, z) + noise(x + 1, z) + noise(x, z - 1) + noise(x, z + 1)
  return (corners >> 4) + (edges >> 3) + (noise(x, z) >> 2)
}
function sample(x: number, z: number, s: number) {
  const i = Math.floor(x / s),
    j = Math.floor(z / s)
  function blend(a: number, b: number, p: number) {
    const f = (65536 - ((Math.cos(((p % s) * Math.PI) / s) * 65536) | 0)) >> 1
    return ((a * (65536 - f)) >> 16) + ((b * f) >> 16)
  }
  return blend(blend(smooth(i, j), smooth(i + 1, j), x), blend(smooth(i, j + 1), smooth(i + 1, j + 1), x), z)
}
export function baseHeight(x: number, z: number) {
  x += 932731
  z += 556238
  const raw =
    sample(x + 45365, z + 91923, 4) -
    128 +
    ((sample(x + 10294, z + 37821, 2) - 128) >> 1) +
    ((sample(x, z, 1) - 128) >> 2)
  return Math.min(60, Math.max(10, ((raw * 0.3) | 0) + 35)) / 16
}

// JM2 encodes zero as an implicit height and one as an explicit zero step.
export function vertexStep(h: number, x: number, z: number, level: number) {
  return h ? (h === 1 ? 0 : h / 16) : level ? 1.875 : baseHeight(x, z)
}
