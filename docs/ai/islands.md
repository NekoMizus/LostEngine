# Island generation and sculpting

`packages/core/island.ts` · `island-content.ts` · `sculpt.ts` · [workflow](../humans/islands.md)

```ts
generateIsland(options: IslandOptions): Island
islandTerrain(square: Square, catalog: Catalog, island: Island): MapChange[]
prepareIsland(api: Pick<Desktop, 'source' | 'region'>, project: Project, map: string,
  square: Square, island: Island, name?: string): Promise<{text: string, related: Patch[]}>
sculpt(square: Square, map: string, catalog: Catalog, cells: Point[], start: Point,
  mode: SculptMode, strength: number): MapChange[]
```

- Local plane 0, X-major cells. The generator requires 4,096 full water overlays at `h1 f1` and no other records. Resolve floor IDs by symbol. The seed drives terrain, with the central clearing held flat. Defaults use Robot, width 44, beach 3, hills 24, clearing 12 and seed 289. Organic skips fish.
- `prepareIsland` creates draft text via separate MAP, LOC and NPC edits. Stage the label, definition allocations, sailing script and Port Sarim map as related patches. The store converts the Port Sarim patch into a pinned map draft. One [undo frame](state.md) includes both maps and supporting patches. Reject another pending island or a ferry with unsaved Port Sarim edits. Other map drafts remain in the batch. [Workspace](workspace.md) checks the entire batch on save. Reload after success.
- Revision 289 uses `island_saltfish` and `island_freshfish` without a timer or movement enum. Keep category and whirlpool parameters. Two NPC spawns per pool. Reuse compatible definitions.
- One `island_ferryman` route per project. The stationary Travel NPC uses a dedicated opnpc1 script with a members check. Port Sarim `0_47_50_19_10` → selected island local `31,7`. Island `32,6` → `0_47_50_19_11`. Default square `m48_46`, label `=Codexia,3104,2976,1`. Full compile required.
- Sculpt mode takes local cells and the original pointer-down tile. Brush sizes 1, 3, 5, 9. Strength 1–16. Preserve unrelated flags. Height 0 means procedural, 1 explicit sea level. Protect water vertices. Terrain edits check fishing water and adjacent bank access before committing.
