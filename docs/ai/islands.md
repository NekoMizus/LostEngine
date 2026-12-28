# Island generation and sculpting

`packages/core/island.ts` · `island-content.ts` · `sculpt.ts` · [workflow](../humans/islands.md)

```ts
generateIsland(options: IslandOptions): Island
islandTerrain(square: Square, catalog: Catalog, island: Island): MapChange[]
prepareIsland(api: Pick<Desktop, 'source' | 'region'>, project: Project, map: string,
  square: Square, island: Island, name?: string): Promise<{text: string, related: Patch[]}>
sculptFootprint(cells: BrushCell[], start: Point, mode: SculptMode, strength: number,
  maps: { has(name: string): boolean }): SculptFootprint
sculpt(region: Region, catalog: Catalog, brush: SculptFootprint, isFishing: (id: number) => boolean):
  { changes: Map<string, { at: Point, tile: Tile }>, protectedCorners: Set<Corner> }
```

- Local plane 0, X-major cells. The generator requires 4,096 full water overlays at `h1 f1` and no other records. Resolve floor IDs by symbol. The seed drives terrain, with the central clearing held flat. Defaults use Robot, width 44, beach 3, hills 24, clearing 12 and seed 289. Organic skips fish.
- `prepareIsland` creates draft text via separate MAP, LOC and NPC edits. Stage the label, definition allocations, sailing script and Port Sarim map as related patches. The store converts the Port Sarim patch into a pinned map draft. One [undo frame](state.md) includes both maps and supporting patches. Reject another pending island or a ferry with unsaved Port Sarim edits. Other map drafts remain in the batch. [Workspace](workspace.md) checks the entire batch on save. Reload after success.
- Revision 289 uses `island_saltfish` and `island_freshfish` without a timer or movement enum. Keep category and whirlpool parameters. Two NPC spawns per pool. Reuse compatible definitions. If a new fishing or ferry NPC would exceed ID 2047, reject the entire island before staging drafts.
- One `island_ferryman` route per project. The stationary Travel NPC uses a dedicated opnpc1 script with a members check. Port Sarim `0_47_50_19_10` → selected island local `31,7`. Island `32,6` → `0_47_50_19_11`. Default square `m48_46`, label `=Codexia,3104,2976,1`. Full compile required.

## Sculpt terrain

- Plane 0, world cells and original pointer-down tile. Sizes 1, 3, 5, 9, 15, 31. Strength 1–16. Enter with Land, 3×3, Square and falloff disabled.
- [Stroke](state.md) uses radius `r = (size - 1) / 2`. Include tile centers at distance `d <= r` using Euclidean distance for Circle and maximum axis distance for Square. Optional Raise/Lower weight is `1 - d / (r + 1)`. Keep the maximum incident weight per world corner, round strength × weight and skip zero.
- Stream footprint names before projecting. Include corner owners, touching tiles for water protection, four cardinal samples for Smooth and existing fishing neighbors for Water. Missing required maps or failed validation reject the stroke.
- Height 0 resolves to `baseHeight(x,z) * 16`, 1 means sea level. Smooth samples the original region. Flatten uses the starting southwest corner. Water levels all four corners and sets movement bit 0. Height modes skip corners touching water. Preserve unrelated flags, fishing water and access to at least one previously available bank.
- Preview and commit use the same projection. A world corner belongs to the tile starting there. For example, world `64,64` is local `0,0` of `m1_1`. Only [the store](state.md) groups changes and converts to local JM2 coordinates for writing.
