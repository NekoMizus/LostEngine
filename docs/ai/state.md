# State and tools

`packages/core/store.ts` · Zustand `useStudio(selector)`, `get()`, `set(partial)`.

```ts
type Selection = Point & { line?: number; extras?: number[] }
type Tool = 'Select' | 'Move' | 'Rotate' | 'Place' | 'Paint' | 'Sample' | 'Paste'
go(p: Selection, focus = true): Promise<void>
edit(input: MapChange | MapChange[], point?: Point): void
transform(p: Partial<Placement>, turns = 0): void
rotate(delta = 1): void
undo(redo = false): void
review(patch?: Patch): void
save(): Promise<void>
discard(): void
```

- `selection` world X/Z. `local(p)` masks X/Z with 63. `world(placement,map)` adds square origin. `selection.line` = 1-based scenery row. `selected(state)` returns placement unless asset `state.selected` active.
- `edit` → [modify](maps.md) → readMap → replace active square. One batch = one undo frame (text + selection). 100-frame edit history. New edit clears redo. Undo restores in memory.
- `dirty()` compares `saved` to active source. `ready()` opens review and blocks square changes, source opening, builds, play, project reload. Retry action after resolution.
- Map save advances `saved`. Discard restores baseline, clears stacks. Square switch clears stacks. Project open/reload also clears clipboard and brush. `task(label, fn)` skips while busy, reports errors, clears busy.

## Selection and paint

`packages/core/tools.ts` + `packages/editors/world.tsx`

- `togglePlacement(loc)` toggles membership. `group()[0]` pivot. `arrange(items, target, turns)` local offsets, clockwise `[x,z] → [z,-x]`, preserve level deltas. Invalid origin rejects batch.
- `copyGroup()` → `pasteTool()` → repeated click. Move/Paste/Place scenery rotate preview via `angle`.
- `stroke(points,from,to,size)` mutates Map keyed by tile. Interpolate, clip, dedupe. Sizes 1/3/5. Commit on release. Floor writes `id+1` to `o` when `overlay=yes` else `u`. Sample prefers `o || u`. NPC/OBJ single click.
