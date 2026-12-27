// The OB2 and animation value streams share a signed smart representation.
export function integer(n: number, min: number, max: number, name: string) {
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error(name + ' must be an integer from ' + min + ' to ' + max + '.')
  return n
}

export function word(out: number[], value: number, name = 'Section length') {
  integer(value, 0, 65535, name)
  out.push(value >> 8, value & 255)
}

export function smart(out: number[], value: number, name: string) {
  integer(value, -16384, 16383, name)
  if (value >= -64 && value <= 63) out.push(value + 64)
  else word(out, value + 49152)
}

export const assetLimit = 1024 * 1024

export function binary(...sections: number[][]) {
  const size = sections.reduce((n, section) => n + section.length, 0)
  if (size > assetLimit) throw Error('Asset exceeds 1 MiB.')
  const bytes = new Uint8Array(size)
  let start = 0
  for (const section of sections) {
    bytes.set(section, start)
    start += section.length
  }
  return bytes
}

// The 289 client's 2048-entry tables use this rounded step and truncate to 16.16.
export function anglePair(angle: number) {
  const a = (angle & 2047) * 0.0030679615
  return [Math.trunc(Math.sin(a) * 65536), Math.trunc(Math.cos(a) * 65536)]
}
