# JM2 map API

`packages/formats/map.ts` · [file syntax](content-formats.md)

```ts
type Point = { level: number; x: number; z: number }
type Placement = Point & { id: number; shape: number; angle: number; line: number }
type SpawnRow = Point & { type: 'NPC' | 'OBJ'; id: number; count: number; line: number }
type Tile = { h: number; u: number; o: number; shape: number; rotation: number; flags: number }
type Square = {
  source: string
  land: Map<number, Tile>
  locs: Placement[]
  spawns: SpawnRow[]
  npcs: Map<number, number[]>
  objects: Map<number, { id: number; count: number }[]>
}
type Ids = Record<'loc' | 'npc' | 'obj', Set<number>>
type MapChange =
  | { kind: 'loc'; before?: Placement; after?: Placement }
  | { kind: 'tile'; at: Point; tile: Tile }
  | { kind: 'spawn'; at: Point; type: 'NPC' | 'OBJ'; id: number; count: number; remove?: boolean; before?: SpawnRow }

readMap(source: string, ids?: Ids): Square
modify(source: string, input: MapChange | MapChange[]): string
type MapAsset = 'underlay' | 'overlay' | 'loc' | 'npc' | 'obj'
remapSquare(square: Square, resolve: (kind: MapAsset, id: number) => number): string
```

- `squareName(3225,3232) → 'm50_50'`. `origin('m50_50') → {x:3200,z:3200}`. Local `x=25,z=32`. `key(p) = level*4096 + x*64 + z`.
- `readMap` validates structure and supplied ID sets. `modify` patches one section per call. Match coordinates numerically, including leading zeroes. Keep the coordinate spelling when a row stays on its tile. Preserve unrelated rows and line endings. Reparse after edits to refresh lines and validate.
- LOC update uses before + after. Delete omits after. Append omits before (use `after.line = 0`, ignored on write). Before must match 1-based row and placement values. Stacked placements distinct.
- Tile replaces full record. Empty output removes row. The ordered `spawns` array retains 1-based source lines. NPC count is 1 in memory and omitted on disk. Grouped `npcs` and `objects` still feed packing.
- For an individual spawn, pass `before` from the current square. The section, original line and values must match. Supply the new local `at`, ID and count to replace that line, or `remove: true` to delete it. Without `before`, append or remove the first numerically matching row for bulk tools.
- [Map transfer](transfer.md) calls `remapSquare` on parsed JM2 with zero-based pack IDs. Only present references invoke the resolver. Reparse and pack before saving.

## Rotate one placement

```ts
const before = square.locs.find(p => p.line === line)
if (!before) throw Error('Missing selection')
const after = { ...before, angle: (before.angle + 1) % 4 }
const text = modify(square.source, { kind: 'loc', before, after })
```

Renderer edits use [store.edit](state.md) and review. Save through [Desktop](desktop-api.md).
