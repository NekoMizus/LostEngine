# State and tools

`packages/core/store.ts` · Zustand `useStudio(selector)`, `get()`, `set(partial)`.

```ts
type Selection = Point & { line?: number; extras?: { map: string; line: number }[] }
type Tool = 'Select' | 'Room' | 'Area' | 'Move' | 'Rotate' | 'Place' | 'Paint' | 'Sample' | 'Paste' | 'Collision' | 'Sculpt'
type EditableLayer = Exclude<Layer, 'Grid' | 'Upper levels'>
activeLayer(s = get()): EditableLayer | undefined
activateLayer(layer: EditableLayer, asset?: Definition, sample?: Placement): void
paintCollision(points: Point[], block: boolean): void
startRoom(): void
applyRoom(): void
startSculpt(): void
projectSculpt(brush: SculptFootprint): ReturnType<typeof sculpt>
sculptStroke(cells: BrushCell[], start: Point): void
paintTiles(points: Point[], brush: {block: boolean} | {field: 'o' | 'u'; value: number}, end?: Point): void
placeScenery(next: Placement[], originals?: Placement[]): void
cancelPending(): void
mapStream(): { preview(names: string[]): void; request(names: string[], keep: Set<string>): void; stop(): void }
go(p: Selection, focus = true): Promise<void>
edit(input: MapChange | MapChange[], point?: Point): void
transform(p: Partial<Placement>, turns = 0): void
rotate(delta = 1): void
undo(redo = false): void
newSquare(): void
createSquare(reviewId: string): Promise<void>
review(patch?: Patch): void
save(): Promise<void>
discard(): void
```

- One `mapStream()` per viewport. Request missing squares in priority order, four per batch. Prioritize pending edits and preview squares over camera requests. Pin those squares, all selected maps and all keys of `drafts`, prune distant clean entries and merge reads only into missing entries. Call `stop()` on unmount. Camera motion never calls `go`. Explicit navigation reuses cached squares and keeps drafts and history without a prompt.
- `selection` world X/Z. `local(p)` masks X/Z with 63. `world(placement,map)` adds square origin. `selection.line` = 1-based scenery row. `selected(state)` returns placement unless asset `state.selected` active.
- `edit` accepts active-square local changes. World tools resolve each owner before converting to local coordinates. Queue one pending operation until all required squares load. Cancel on Escape, tool or project change, disposal or read failure.
- `editBatch` runs [modify](maps.md) and `readMap` on each changed square. Check fishing water and banks against the complete proposed region before publishing one update. Load missing neighboring squares through the pending gesture and retry against current drafts. Read-only neighbors stay out of the frame. Skip unchanged files. A frame records affected texts before and after, jump points, both selections and related patches. One chronological 100-frame history. A new edit clears redo. Undo and redo restore the selection and jump to the affected square, even after a clean square was evicted.
- `drafts[name]` holds baseline text in `before` and a jump `point`. Current text lives in `region[name].source`. Matching the baseline removes the draft. `dirty()` checks all drafts and related patches. `ready()` opens review and blocks opening existing sources, builds, Play and project changes. Retry action after resolution. [Play draft](playtesting.md) takes a private snapshot without passing the saved-build gate. Live tracking and console state use separate `usePlay` storage in `packages/core/play-session.ts`.
- [Island generation](islands.md) stages linked changes with the map and reloads after save.
- `connectProjects()` owns [checkpoint timing](recovery.md) and [external changes](shared.md). `loadProject` checks recovery before loading the first region so a damaged map cannot hide the draft diff. `resumeDraft` restores selection, region overlays, linked patches and both stacks. `external` lists changed paths for the active project. Dispose subscriptions on unmount.
- `newSquare()` uses the same draft gate. The square dialog owns a separate [creation review](workspace.md#create-a-square). Success reloads and centers the new map. A reload error after creation leaves the committed files in place.
- New scripts bypass the map gate. `modalSource.initial` holds template text, including an empty string. Keep SourceEditor mounted during review. The desktop close guard combines `sourceDirty` with `dirty()`. Append the [creation patch](workspace.md#create-a-script) after linked files and map drafts. Cancel retains edits. Discard drops the reviewed batch. Success reloads and selects Source files.
- Review stores `{kind, patches}`. Group by file for display only. Send the ordered patches in one save call. Failure keeps review, drafts and history. Ordinary map save clears drafts and retains both stacks. Discard restores every baseline and clears stacks. Project open/reload also clears clipboard and brush. `task(label, fn)` skips while busy, reports errors, clears busy.

## Selection and paint

`packages/core/tools.ts` + `packages/editors/world.tsx`

- `activateLayer` reveals the layer, selects Paint/Place/Collision and synchronizes compatible assets. `placeLayer` distinguishes Scenery, NPC spawns and Ground items. Hiding the active layer returns to Select. Move/Rotate/Paste target Scenery.
- `paintCollision` takes deduplicated world points on the active plane across existing squares. Set/clear only `flags & 1`. Skip unchanged cells and reject the batch if any result exceeds 32. For example, blocking `f6` yields `f7`. One stroke = one edit.
- `packages/editors/context.tsx` builds actions for individual visible targets from [context hits](rendering.md). Use the target row directly for scenery edits. Paste here accepts a single placement.
- `togglePlacement(loc, map)` toggles a map/row pair. `group()` returns world placements, pivot first. `transform` accepts pivot-square offsets (including out-of-square X/Z). `arrange(items, target, turns)` uses world offsets, clockwise `[x,z] → [z,-x]`, preserve level deltas. `placeScenery` pairs original and destination anchors by index. Update local rows in place, delete outgoing rows and append arrivals. Rebuild selection by row order to distinguish stacks. Invalid anchors reject the batch.
- `copyGroup()` → `pasteTool()` → repeated click. Move/Paste/Place scenery rotate preview via `angle`.
- `stroke(points,from,to,size,shape?,falloff?)` interpolates into a Map keyed by world level, X and Z. Defaults to Square, no falloff. Only [Sculpt](islands.md#sculpt-terrain) uses optional shapes, weights and sizes above 5. Cancel pending strokes when mode, shape, falloff or strength changes. Commit on release. Floor writes `id+1` to `o` when `overlay=yes` else `u`. Sample prefers `o || u`. NPC/OBJ single click.

## Individual spawns

`packages/core/spawns.ts` · [Walkthrough](../humans/objects-and-spawns.md#edit-one-spawn) · [JM2 rows](maps.md)

- `inspectSpawn({ map, square, row })` takes a current active-square snapshot and one of its `spawns` rows. Keep `selection.line` for scenery. `spawnDraft.fields` holds world X/Z, level, ID and count. Selection and preview leave history and map text untouched.
- `previewSpawn(draft)` projects a world point, local destination, asset, neighboring map names and validation error. Pin bank dependencies through the viewport stream. `applySpawn(draft)` requires the live draft and rechecks it before committing a single row in one frame. `removeSpawn(target)` checks the snapshot and removes the original row. Navigation, tool changes, hiding the layer or replacing the square clears the draft.
- Stay inside the active square on plane 0–3. Resolve the same asset kind, including pending island NPCs. Allow up to 255 rows per type per tile. Quantities are 1–255, preserving an existing zero. `placeSpawn(point, brush)` starts items at 1. New fishing destinations require the water overlay and a cardinal non-water bank with movement bit clear on the same plane.

## Directional collision

`packages/core/collision.ts` · Static revision 289 rules. No Engine dependency.

- `buildCollisionIndex(region, catalog, level)` takes loaded drafts, a scenery ID map in `definitions`, a model name set in `names` and an effective plane. Plane 1 flag 2 lowers each terrain or placement anchor one level. Ignore negative levels.
- `inspectStep(index, from, to, size = 1)` takes adjacent world points on that plane. Returns `movement` and `projectiles` (Open, Blocked or Unknown), source `terrain`, placement `rows` deduplicated by map and line, and `missing` maps. For a 1×1 diagonal, check the destination and both orthogonal steps. For 2×2 movement, `stepChecks` tests both leading corners or the diagonal corner and both swept flanks. Unknown data takes precedence. Projectile checks use directional masks only.
- `blockwalk=no` disables both channels. `blockrange=no` leaves movement only. Shapes 0–3 mirror wall faces on both tiles, 4–8 have no collision, 9–21 use rotated width and length, and active 22 blocks walking only. Infer absent active from a shape 10 model or an operation.
- `inspectEdge(from, direction)` selects Collision → Inspect edges. Directions run clockwise from west (0) to southwest (7). For example, `inspectStep(index, p, neighbor(p, 4))` tests east.
- `stageFix(map, fix, catalog)` previews one local terrain or wall edit. `applyFix(preview, catalog)` revalidates the snapshot, then uses one history frame while preserving the inspected step. Selection, source or tool changes invalidate the preview. Use `go(world(loc, map))` for the exact stacked row.

## Walking routes

`packages/core/route.ts` · `findRoute(index, start, end, { size: 1, limit: 128 })` takes world points on the index plane. Size is 1 or 2. The southwest anchor must reach the exact destination. The starting footprint must be loaded. Like revision 289, movement checks entry and assumes the actor already occupies its starting tiles.

- Limit is 32, 64 or 128 tiles per side. The whole footprint must fit from `start - limit / 2` inclusive to `start + limit / 2` exclusive on each axis. Breadth-first order is W, E, S, N, SW, SE, NW, NE.
- Optional `avoid(ground)` in the options marks extra blocked tiles in both the straight-line check and the search. It receives the loaded `terrainAt` result. [Patrols](gameplay.md) use it for stationary NPCs and upper-floor gaps without changing the map.
- `Reachable` returns an inclusive `path` and `distance` in steps. Other statuses return an empty path. `Outside search limit` rejects a distant target. If no known path exists, retry allowing unknown faces while retaining known blocks to distinguish `Unknown territory` from `Unreachable within search area`.
- Optional `failure` holds the first non-open step along a one-tile interpolated stroke, even on a successful detour. Inspect its `from`, `to` and `step` for source rows, flags and missing maps.
- Collision → Route stores `route: {start, end?}` and `routeOptions` outside history. `mapStream` pins available `routeMaps`. Derive results from live drafts after streaming, edits or undo. Escape, project or plane changes and hiding Collision clear the endpoints.

## Rectangular areas

- `startArea()` enters Area mode. Drag on the active plane. `captureArea(square, map, anchor, end, definitions)` takes inclusive world corners in one square. Store the resulting `Area` in `rectangle`. Cells and scenery use offsets from the first corner. Capture stacked rows and spawn quantities independently of visibility.
- `areaLayers` defaults to floors and scenery. `captureStamp()` saves the snapshot and layer choices in `areaClipboard`. `pasteArea()` sets a repeatable `areaPreview`. `captureStamp(true)` previews a single move. Exiting Area clears the rectangle and preview. Square, plane and project changes or discard invalidate the area clipboard.
- `projectArea(square, stamp, target, angle)` supplies world points, adjusted scenery anchors, spawn markers, occupied tile count and validation errors. Clockwise quarter turns rotate overlay and scenery angles. Reject crossings even when the neighbor exists. A large placement belongs to its starting tile.
- `placeArea(target)` uses `areaChanges` to clear the selected source layers on moves, then write the snapshot. Merge floor fields and bit 0 into destination tiles, preserving heights. Emit one final change per terrain tile. Append placements even at occupied anchors. Patch LOC before MAP, NPC and OBJ to keep original line numbers valid. Reparse and check fishing once before publishing one undo frame.

## Prefabs

- `packages/core/prefabs.ts` builds an ID and symbol index per kind with `prefabCatalog(project.catalog)`. `captureDesign(rectangle, areaLayers, index)` requires catalog symbols only for checked layers. Persist through [Desktop](desktop-api.md#prefab-storage).
- Design v1 stores width and length (1–64), first-corner pivot and placement offsets from the southwest corner, layer switches and X-major cells indexed by `x * length + z`. Keep nullable floor symbols, overlay shape and rotation, blocking bit, scenery shapes and angles, ordered spawn stacks and counts. Omit heights, source rows, map, plane and asset IDs.
- `resolveDesign(design, index, map, anchor)` builds an independent copy stamp on the active plane. Use current footprints, encode floors as ID + 1 and reject missing or unrepresentable symbols. **Place** calls `startArea()` and sets `areaPreview` without replacing either clipboard. Use normal Area rotation, validation and history.

## Rooms

- `startRoom()` initializes `room` with `roomCatalog(project)`, symbol options and no outline. The 289 timber preset requires the floor, wall and roof symbols, models and referenced textures. Empty doorway and roof symbols mean a gap and no roof respectively.
- `packages/core/room.ts` exposes `projectRoom(square, map, level, draft)`. Supply inclusive world corners and one non-corner edge tile as `outline.opening`. The plan contains world preview points, walls, roof, entrance, invalid points and issues. `roomChanges(plan)` rejects issues or an absent opening and returns local JM2 changes.
- Require a flat 3×3 or larger base, all vertices and the exterior approach in the active square. Reject blocking, bridges, intersecting scenery footprints, occupied upper floors and nonstandard roof spacing. Use wall shape 0 along west/north/east/south at angles 0/1/2/3 and a single shape 2 at each clockwise join. The optional doorway uses nonblocking shape 0. Roof edges and corners use shapes 12 and 13 rotated two additional turns. Fill with shape 17 on level + 1.
- `applyRoom()` rechecks the current square and uses one `editBatch`. Replace floor coverage, preserve heights and spawns, and OR flags with 4 under a roof. Select the opening. Leaving Room, changing the active square, plane, project or square contents, or discarding edits clears the preview.

## Dungeons

`packages/core/dungeon.ts` · [walkthrough](../humans/map-editing.md#generate-a-dungeon)

```ts
generateDungeon(width: number, length: number, options: DungeonOptions): DungeonLayout
projectDungeon(square: Square, area: Area, catalog: RoomCatalog, options: DungeonOptions): DungeonPlan
dungeonChanges(plan: DungeonPlan): MapChange[]
startDungeon(): void
applyDungeon(area: Area, options: DungeonOptions): void
```

- `startDungeon` enters Area if needed. With a completed rectangle it opens panel `dungeon`. Options default to `{ seed: 289, rooms: 6, min: 3, max: 7, corridor: 2, floor: 'darkstone', wall: 'castlewall' }`. Resolve symbols through the room catalog.
- Local offsets from southwest, X-major reachable keys `x * length + z`. Seeded splits reserve a perimeter and a gap between children. Capacity per dimension is `floor((size - 1) / (min + 1))` before splitting. Join closest child rooms, carve opposite gates along the longer axis (X on ties), then flood-fill cardinal neighbors. Invalid settings throw before editing.
- Each boundary between walkable and blocked tiles belongs to the east or south tile. Encode west and north edges as shape 0 at angles 0 and 1 respectively, or both as shape 2 at angle 0. For example, a 17×13 default layout yields 125 reachable tiles and 85 placements.
- Projection reports conflicts in relative cells and gate coordinates in world space. Require flat ground without overlays, bridges, blocking, scenery footprints or spawns. Require clear in-square approaches and upper floors outside upper openings. Preserve heights and unrelated flags. Set bit 0 outside the carved path within the rectangle.
- Apply rechecks the live Area and square, rejects issues through `dungeonChanges`, then commits local LOC and MAP changes with the usual fishing guard and one history frame. No seed or extra file is saved.

## Biomes

`packages/core/biome.ts` · [walkthrough](../humans/terrain-and-brushes.md#generate-a-biome)

```ts
biomeMaps(project: Project, area: Area): string[]
biomeCatalog(project: Project, pendingFish?: number[]): Catalog
forest(catalog: Catalog): BiomeOptions
projectBiome(region: Region, area: Area, catalog: Catalog, options: BiomeOptions): BiomePlan
biomeChanges(plan: BiomePlan): MapChange[]
startBiome(): void
applyBiome(area: Area, options: BiomeOptions): Promise<void>
```

- Use a completed plane 0 Area in one square. The viewport pins existing squares from `tools.biomeMaps` for nearby fishing spots and rotated scenery. Include pending island IDs via `pendingFishingIds(related)`.
- Options use integer seed 0–999999, density 0–100 percent, spacing 0–8 empty tiles, `floors: {symbol: string, weight: number}[]` with weights 1–999, `scenery: string[]` for shape 10 and `clearings: Set<number>`. Clearing, surface and mask keys are southwest-relative `x * length + z`.
- Coordinate samples choose clustered underlays and at most one scenery candidate per eligible tile. Resolve candidates in seeded priority order with X-major ties. Check the full footprint against the mask, selection and existing or accepted scenery, including diagonal spacing. Protect the four cardinal banks of each fishing spot.
- Preview reports changed underlays, accepted placements, protected tile counts and skipped scenery by reason. For example, a clear revision 289 grass rectangle from `3217,3226` to `3233,3238` with Forest defaults changes 66 floors and adds 11 placements.
- Projection throws for invalid options or missing dependencies. Apply rechecks the live selection and drafts, rejects empty changes and commits local LOC and MAP changes as one undo frame. Only `u` changes on terrain records. No generator settings are persisted.
