export function check(x: unknown, message: string): asserts x {
  if (!x) throw Error(message)
}
export function problem(e: unknown) {
  return e instanceof RangeError
    ? 'Truncated or oversized record'
    : e instanceof Error
      ? e.message
      : String(e)
}
export function jsHash(name: string) {
  let hash = 0
  for (const c of name.toLowerCase()) hash = (hash * 31 + c.charCodeAt(0)) | 0
  return hash
}
export function jagHash(name: string) {
  let hash = 0
  for (const c of name.toUpperCase()) hash = (hash * 61 + c.charCodeAt(0) - 32) | 0
  return hash
}
