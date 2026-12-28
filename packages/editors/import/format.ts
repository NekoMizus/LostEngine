export function message(e: unknown) {
  return (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  )
}
export function size(n: number | null) {
  if (n === null) return 'New'
  return n >= 1048576
    ? (n / 1048576).toFixed(1) + ' MiB'
    : n >= 1024
      ? (n / 1024).toFixed(1) + ' KiB'
      : n + ' B'
}
