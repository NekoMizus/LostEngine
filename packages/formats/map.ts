// JM2 source coordinates are local to a 64×64 square. A tile may have many placements.
export type Point = { level: number; x: number; z: number }
export type Placement = Point & { id: number; shape: number; angle: number; line: number }
export type SpawnRow = Point & { type: 'NPC' | 'OBJ'; id: number; count: number; line: number }
export type Tile = { h: number; u: number; o: number; shape: number; rotation: number; flags: number }
export const emptyTile: Tile = { u: 0, h: 0, o: 0, rotation: 0, shape: 0, flags: 0 }
export type Square = {
  source: string
  land: Map<number, Tile>
  locs: Placement[]
  spawns: SpawnRow[]
  npcs: Map<number, number[]>
  objects: Map<number, { id: number; count: number }[]>
}
export type Ids = Record<'loc' | 'npc' | 'obj', Set<number>>
export function key({ level, x, z }: Point) {
  return level * 4096 + x * 64 + z
}
export function origin(name: string) {
  const m = /^m(\d+)_(\d+)$/.exec(name)
  if (!m) throw Error('Invalid map square')
  return { x: +m[1] * 64, z: +m[2] * 64 }
}
export function squareName(x: number, z: number) {
  return 'm' + Math.floor(x / 64) + '_' + Math.floor(z / 64)
}
function check(n: number, max: number) {
  if (!Number.isInteger(n) || n < 0 || n > max) throw Error('Value outside 0–' + max + ': ' + n)
  return n
}
export function checkPoint(p: Point) {
  check(p.level, 3)
  check(p.x, 63)
  check(p.z, 63)
}
export function checkLoc(p: Placement) {
  checkPoint(p)
  check(p.shape, 22)
  check(p.angle, 3)
  check(p.id, 32766)
}
function add<T>(map: Map<number, T[]>, k: number, value: T) {
  const list = map.get(k)
  if (list) {
    check(list.length + 1, 255)
    list.push(value)
  } else map.set(k, [value])
}
function tile(data: string) {
  const result = { ...emptyTile }
  const seen = new Set()
  for (const token of data.split(' ')) {
    const m = /^([huof])(\d+)(?:;(\d+)(?:;(\d+))?)?$/.exec(token)
    if (!m || seen.has(m[1]) || (m[3] && m[1] !== 'o')) throw Error('Unsupported terrain token ' + token)
    seen.add(m[1])
    const value = +m[2]
    if (m[1] !== 'h' && !value) throw Error('Zero layer ' + token)
    switch (m[1]) {
      case 'h':
        result.h = check(value, 255)
        break
      case 'u':
        result.u = check(value, 174)
        break
      case 'f':
        result.flags = check(value, 32)
        break
      case 'o':
        result.o = check(value, 255)
        result.shape = check(Number(m[3] ?? 0), 11)
        result.rotation = check(Number(m[4] ?? 0), 3)
    }
  }
  return result
}
export function readMap(source: string, ids?: Ids): Square {
  const square: Square = {
    source,
    land: new Map(),
    locs: [],
    spawns: [],
    npcs: new Map(),
    objects: new Map(),
  }
  let section = '',
    line = 0
  const seen = new Set<string>()
  try {
    for (const row of source.split(/\r?\n/)) {
      line++
      if (!row) continue
      const header = /^==== (MAP|LOC|NPC|OBJ) ====$/.exec(row)
      if (header) {
        section = header[1]
        if (seen.has(section)) throw Error('Duplicate section ' + section)
        seen.add(section)
        continue
      }
      const m = /^([0-3]) (\d+) (\d+): (.+)$/.exec(row)
      if (!section || !m) throw Error('Unsupported map record ' + row.slice(0, 60))
      const point = { level: +m[1], x: +m[2], z: +m[3] }
      checkPoint(point)
      const k = key(point)
      if (section === 'MAP') {
        if (square.land.has(k)) throw Error('Duplicate terrain tile')
        square.land.set(k, tile(m[4]))
        continue
      }
      if (!/^\d+( \d+){0,2}$/.test(m[4])) throw Error('Malformed placement')
      const values = m[4].split(' ').map(Number)
      const [id, shape = 10, angle = 0] = values
      check(id, 65535)
      const kind = section.toLowerCase() as keyof Ids
      if (ids && !ids[kind].has(id)) throw Error('Unknown ' + section + ' ID ' + id)
      if (section === 'LOC') {
        const loc = { ...point, id, shape, angle, line }
        checkLoc(loc)
        square.locs.push(loc)
      } else if (section === 'NPC' && values.length === 1) {
        add(square.npcs, k, id)
        square.spawns.push({ ...point, type: section, id, count: 1, line })
      } else if (section === 'OBJ' && values.length === 2) {
        const count = check(shape, 255)
        add(square.objects, k, { id, count })
        square.spawns.push({ ...point, type: section, id, count, line })
      } else throw Error('Unexpected ' + section + ' values')
    }
    if (!seen.has('MAP') || !seen.has('LOC')) throw Error('Expected MAP and LOC sections')
  } catch (e) {
    throw Error('Line ' + line + ' — ' + (e as Error).message)
  }
  return square
}

export type MapChange =
  | { kind: 'loc'; before?: Placement; after?: Placement }
  | { kind: 'tile'; at: Point; tile: Tile }
  | {
      kind: 'spawn'
      at: Point
      type: 'NPC' | 'OBJ'
      id: number
      count: number
      remove?: boolean
      before?: SpawnRow
    }

function position(p: Point) {
  checkPoint(p)
  return [p.level, p.x, p.z].join(' ') + ': '
}
// JM2 coordinates and placement values can have leading zeroes.
function unpad(row: string) {
  return row.replace(/\b0+(?=\d)/g, '')
}
function rowPrefix(row: string) {
  return row.match(/^[0-3] \d+ \d+: /)?.[0] ?? ''
}
function printLoc(p: Placement) {
  checkLoc(p)
  return (
    position(p) +
    [p.id, ...(p.shape !== 10 || p.angle ? [p.shape] : []), ...(p.angle ? [p.angle] : [])].join(' ')
  )
}
function printSpawn(p: Point, type: SpawnRow['type'], id: number, count: number) {
  return position(p) + check(id, 65535) + (type === 'OBJ' ? ' ' + check(count, 255) : '')
}
function printTile(t: Tile) {
  return [
    t.h && 'h' + t.h,
    t.o && 'o' + t.o + (t.shape || t.rotation ? ';' + t.shape : '') + (t.rotation ? ';' + t.rotation : ''),
    t.flags && 'f' + t.flags,
    t.u && 'u' + t.u,
  ]
    .filter(Boolean)
    .join(' ')
}
// Patch just the chosen record. Keep untouched bytes including whitespace, CRLF and a missing final newline.
export function modify(source: string, input: MapChange | MapChange[]) {
  const changes = Array.isArray(input) ? input : [input]
  if (!changes.length) return source
  const first = changes[0]
  const lines: string[] = source.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const nl = source.includes('\r\n') ? '\r\n' : '\n'
  const section = first.kind === 'loc' ? 'LOC' : first.kind === 'tile' ? 'MAP' : first.type
  const header = '==== ' + section + ' ===='
  let start = lines.findIndex((l) => l.trimEnd() === header)
  if (start < 0) {
    start = lines.length
    lines.push(nl + header + nl)
  }
  let end = start + 1
  while (end < lines.length && !lines[end].startsWith('====')) end++
  while (end > start + 1 && !lines[end - 1].trim()) end--
  const terminated = lines[end - 1].endsWith('\n')
  const additions: string[] = []
  const tiles = new Map<string, number>()
  if (first.kind === 'tile') for (let i = start + 1; i < end; i++) tiles.set(unpad(rowPrefix(lines[i])), i)
  for (const change of changes) {
    if (change.kind !== first.kind || (change.kind === 'spawn' && change.type !== section))
      throw Error('Mixed map sections')
    let row = '',
      index = -1
    if (change.kind === 'loc') {
      if (change.before) {
        index = change.before.line - 1
        const prefix = rowPrefix(lines[index] ?? '')
        if (index <= start || index >= end || unpad(prefix) !== position(change.before))
          throw Error('Stale selection')
        const [id, shape = 10, angle = 0] = lines[index].slice(prefix.length).trimEnd().split(' ').map(Number)
        if (id !== change.before.id || shape !== change.before.shape || angle !== change.before.angle)
          throw Error('Stale selection')
        if (change.after && printLoc(change.before) === printLoc(change.after)) continue
      }
      if (change.after) row = printLoc(change.after)
    } else {
      const prefix = position(change.at)
      if (change.kind === 'tile') {
        const info = printTile(change.tile)
        if (info) row = prefix + info
        index = tiles.get(prefix) ?? -1
      } else {
        row = printSpawn(change.at, change.type, change.id, change.count)
        if (change.before) {
          const before = change.before
          index = before.line - 1
          const original = unpad(lines[index]?.trimEnd() ?? '')
          if (
            index <= start ||
            index >= end ||
            before.type !== change.type ||
            original !== printSpawn(before, change.type, before.id, before.count)
          )
            throw Error('Stale spawn selection')
          if (change.remove) row = ''
          else if (row === original) continue
        } else if (change.remove) {
          index = lines.findIndex((l, i) => i > start && i < end && unpad(l.trimEnd()) === row)
          if (index < 0) throw Error('Missing spawn')
          row = ''
        }
      }
    }
    if (index >= 0) {
      if (row) {
        const prefix = rowPrefix(lines[index])
        const normalized = unpad(prefix)
        if (row.startsWith(normalized)) row = prefix + row.slice(normalized.length)
        lines[index] = row + (lines[index].match(/\r?\n$/)?.[0] ?? '')
      } else lines[index] = ''
    } else if (row) additions.push(row)
  }
  if (additions.length) {
    const row = additions.join(nl)
    // Deleting the last row leaves an empty slot. Keep the original section terminator.
    while (end > start + 1 && !lines[end - 1]) end--
    const prefix = lines[end - 1].endsWith('\n') ? '' : nl
    lines.splice(end, 0, prefix + row + (terminated ? nl : ''))
  }
  return lines.join('')
}

export type MapAsset = 'underlay' | 'overlay' | 'loc' | 'npc' | 'obj'

// Work in pack IDs throughout. Only floor references are one-based in JM2.
// Patch the ID tokens in already parsed rows so h0, stacking order, omitted
// defaults, line endings and even zero-padded coordinates survive transfer.
export function remapSquare(square: Square, resolve: (kind: MapAsset, id: number) => number) {
  const rows = square.source.split('\n')
  function replace(line: number, kind: MapAsset, id: number) {
    const target = resolve(kind, id)
    if (target !== id) rows[line - 1] = rows[line - 1].replace(/: \d+/, ': ' + target)
  }
  for (const p of square.locs) replace(p.line, 'loc', p.id)
  for (const p of square.spawns) replace(p.line, p.type === 'NPC' ? 'npc' : 'obj', p.id)
  return rows.join('\n').replace(/\b([uo])(\d+)/g, (token, layer, value) => {
    const id = Number(value) - 1
    const target = resolve(layer === 'u' ? 'underlay' : 'overlay', id)
    return target === id ? token : layer + String(target + 1)
  })
}
