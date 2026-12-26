# State and tools

`packages/core/store.ts` · Zustand `useStudio(selector)`, `get()`, `set(partial)`.

```ts
type Selection = Point & { line?: number; extras?: number[] }
type Tool = 'Select' | 'Move' | 'Rotate' | 'Place' | 'Paint' | 'Sample' | 'Paste' | 'Collision' | 'Sculpt'
type EditableLayer = Exclude<Layer, 'Grid' | 'Upper levels'>
activeLayer(s = get()): EditableLayer | undefined
activateLayer(layer: EditableLayer, asset?: Definition, sample?: Placement): void
paintCollision(points: Point[], block: boolean): void
mapStream(): { request(names: string[], keep: Set<string>): void; stop(): void }
go(p: Selection, focus = true): Promise<void>
edit(input: MapChange | MapChange[], point?: Point): void
transform(p: Partial<Placement>, turns = 0): void
rotate(delta = 1): void
undo(redo = false): void
review(patch?: Patch): void
save(): Promise<void>
discard(): void
```

- One `mapStream()` per viewport. Request missing squares in priority order, four per batch. Pin the active square and all keys of `drafts`, prune distant clean entries and merge reads only into missing entries. Call `stop()` on unmount. Camera motion never calls `go`. Explicit navigation reuses cached squares and keeps drafts and history without a prompt.
- `selection` world X/Z. `local(p)` masks X/Z with 63. `world(placement,map)` adds square origin. `selection.line` = 1-based scenery row. `selected(state)` returns placement unless asset `state.selected` active.
- `edit` → [modify](maps.md) → readMap → replace active square. A frame records the map, affected texts before and after, jump points, both selections and related patches. One chronological 100-frame history. A new edit clears redo. Undo and redo restore the selection and jump to the affected square, even after a clean square was evicted.
- `drafts[name]` holds baseline text in `before` and a jump `point`. Current text lives in `region[name].source`. Matching the baseline removes the draft. `dirty()` checks all drafts and related patches. `ready()` opens review and blocks source opening, builds, Play and project changes. Retry action after resolution.
- [Island generation](islands.md) stages linked changes with the map and reloads after save.
- Review stores `{kind, patches}`. Group by file for display only. Send the ordered patches in one save call. Failure keeps review, drafts and history. Ordinary map save clears drafts and retains both stacks. Discard restores every baseline and clears stacks. Project open/reload also clears clipboard and brush. `task(label, fn)` skips while busy, reports errors, clears busy.

## Selection and paint

`packages/core/tools.ts` + `packages/editors/world.tsx`

- `activateLayer` reveals the layer, selects Paint/Place/Collision and synchronizes compatible assets. `placeLayer` distinguishes Scenery, NPC spawns and Ground items. Hiding the active layer returns to Select. Move/Rotate/Paste target Scenery.
- `paintCollision` takes deduplicated world points on the active square and plane. Set/clear only `flags & 1`. Skip unchanged cells and reject the batch if any result exceeds 32. For example, blocking `f6` yields `f7`. One stroke = one edit.
- `packages/editors/context.tsx` builds actions for individual visible targets from [context hits](rendering.md). Use the target row directly for scenery edits. Paste here accepts a single placement.
- `togglePlacement(loc)` toggles membership. `group()[0]` pivot. `arrange(items, target, turns)` local offsets, clockwise `[x,z] → [z,-x]`, preserve level deltas. Invalid origin rejects batch.
- `copyGroup()` → `pasteTool()` → repeated click. Move/Paste/Place scenery rotate preview via `angle`.
- `stroke(points,from,to,size)` mutates Map keyed by tile. Interpolate, clip, dedupe. Sizes 1/3/5. Commit on release. Floor writes `id+1` to `o` when `overlay=yes` else `u`. Sample prefers `o || u`. NPC/OBJ single click.
