export function hsl15(rgb: number) {
  const r = ((rgb >> 10) & 31) / 31,
    g = ((rgb >> 5) & 31) / 31,
    b = (rgb & 31) / 31
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    l = (hi + lo) / 2
  const h =
    hi === lo
      ? 0
      : (r === hi ? g - b : g === hi ? b - r : r - g) / (hi - lo) + (hi === r ? 0 : hi === g ? 2 : 4)
  let s = Math.min(255, Math.floor((hi === lo ? 0 : (hi - lo) / (l < 0.5 ? lo + hi : 2 - hi - lo)) * 256))
  const light = Math.min(255, (l * 256) | 0)
  s >>= light > 243 ? 4 : light > 217 ? 3 : light > 192 ? 2 : light > 179 ? 1 : 0
  return ((((((h / 6) * 256) | 0) & 255) >> 2) << 10) + ((s >> 5) << 7) + (light >> 1)
}
