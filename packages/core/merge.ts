import { key, origin, readMap } from '../formats/map.ts'
import type { Patch } from './api.ts'

export type Side = 'local' | 'incoming'
export type Conflict = {
  id: string
  file: string
  tile: string
  base: string[]
  local: string[]
  incoming: string[]
  ambiguous: boolean
}
export type MergeInput = { file: string; before: string; after: string; incoming: string }
export type MergeReview = { maps: MergeInput[]; related: Patch[]; problems: string[] }

type Row = { line: number; raw: string; value: string }
type Stack = { layer: string; key: number; rows: Row[] }

// Group by semantic tile coordinates, independent of formatting and source line shifts.
// Never pair individual placements across versions, even when IDs look unique.
function groups(source: string) {
  const square = readMap(source)
  const rows = source.split(/\r?\n/)
  const stacks = new Map<string, Stack>()
  let layer = ''
  for (const [line, raw] of rows.entries()) {
    if (!raw) continue
    if (raw.startsWith('====')) {
      layer = raw.split(' ')[1]
      continue
    }
    const [at, body] = raw.split(': ')
    const [level, x, z] = at.split(' ').map(Number)
    const tile = key({ level, x, z })
    const id = layer + ' ' + tile
    if (!stacks.has(id)) stacks.set(id, { layer, key: tile, rows: [] })
    const [asset, shape = 10, angle = 0] = body.split(' ').map(Number)
    const value =
      layer === 'MAP'
        ? JSON.stringify(square.land.get(tile))
        : layer === 'LOC'
          ? [asset, shape, angle].join(' ')
          : body.split(' ').map(Number).join(' ')
    stacks.get(id)!.rows.push({ line, raw, value })
  }
  return stacks
}

function same(a: Row[], b: Row[]) {
  return a.length === b.length && a.every((row, i) => row.value === b[i].value)
}
function duplicates(stack: Row[]) {
  return new Set(stack.map((r) => r.value)).size !== stack.length
}

export function mergeMap({ file, before, after, incoming }: MergeInput, choices: Record<string, Side> = {}) {
  if (before === incoming) {
    readMap(after)
    return { conflicts: [], patch: { file, before, after } }
  }
  const base = groups(before),
    local = groups(after),
    disk = groups(incoming)
  const world = origin(file.slice(5, -4))
  const conflicts: Conflict[] = []
  const lines: string[] = incoming.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const nl = incoming.includes('\r\n') ? '\r\n' : '\n'
  const additions = new Map<string, string[]>()
  for (const name of new Set([...base.keys(), ...local.keys()])) {
    const stack = (local.get(name) ?? base.get(name))!
    const old = base.get(name)?.rows ?? [],
      mine = local.get(name)?.rows ?? [],
      theirs = disk.get(name)?.rows ?? []
    if (same(old, mine) || same(mine, theirs)) continue
    const ambiguous = [old, mine, theirs].some(duplicates)
    if (!same(old, theirs) || (ambiguous && incoming !== before)) {
      const id = file + ' ' + name
      const { layer, key: k } = stack
      const tile =
        layer + ' · ' + (world.x + ((k >> 6) & 63)) + ', ' + (world.z + (k & 63)) + ' · plane ' + (k >> 12)
      const raw = (r: Row) => r.raw
      conflicts.push({
        id,
        file,
        tile,
        base: old.map(raw),
        local: mine.map(raw),
        incoming: theirs.map(raw),
        ambiguous,
      })
      if (choices[id] !== 'local') continue
    }
    for (const [i, row] of theirs.entries()) {
      lines[row.line] = i < mine.length ? mine[i].raw + (lines[row.line].match(/\r?\n$/)?.[0] ?? '') : ''
    }
    if (mine.length > theirs.length) {
      if (!additions.has(stack.layer)) additions.set(stack.layer, [])
      for (const row of mine.slice(theirs.length)) additions.get(stack.layer)!.push(row.raw)
    }
  }
  for (const [layer, rows] of additions) {
    const header = '==== ' + layer + ' ===='
    let start = lines.findIndex((l) => l.trimEnd() === header)
    if (start < 0) {
      start = lines.length
      lines.push((lines.at(-1)?.endsWith('\n') ? '' : nl) + header + nl)
    }
    let end = start + 1
    while (end < lines.length && !lines[end].startsWith('====')) end++
    while (end > start + 1 && !lines[end - 1].trim()) end--
    const prefix = lines[end - 1].endsWith('\n') ? '' : nl
    const suffix = end < lines.length || incoming.endsWith('\n') ? nl : ''
    lines.splice(end, 0, prefix + rows.join(nl) + suffix)
  }
  const result = lines.join('')
  readMap(result)
  return { conflicts, patch: { file, before: incoming, after: result } }
}
