# Desktop API

`packages/core/api.ts` · `window.studio: Desktop` · renderer only. `apps/desktop/{preload,main,worker}.ts`.

```ts
interface ContentProvider {
  open(mode: 'default' | 'choose' | 'reload' | number): Promise<Project | null>
  region(name: string): Promise<Region>
  squares(names: string[]): Promise<Region>
  source(file: string): Promise<string>
  previewSquare(options: SquareOptions): Promise<SquareReview>
  createSquare(reviewId: string): Promise<string>
  save(patch: Patch | Patch[]): Promise<void>
  find(symbol: string): Promise<Match[]>
  build(name: string): Promise<BuildResult>
}
interface Desktop extends ContentProvider {
  play(): Promise<BuildResult>
  cacheOpen(last: boolean): Promise<CacheInfo | null>
  groups(archive: number): Promise<CacheGroup[]>
  inspect(archive: number, id: number): Promise<CacheFile[]>
  reveal(): Promise<void>
  dirty(value: boolean): void
}
```

| Call | Contract |
| --- | --- |
| `open` | default resolves startup folder. choose prompts + persists. reload retains revision. number overrides profile. Cancel/missing current root → null. |
| `region('m50_50')` | [Workspace](workspace.md) returns available 3×3 squares keyed by name. |
| `squares(['m50_50'])` | Reads only requested project squares. Returns a Region keyed by unique name. Unknown names reject. |
| `previewSquare / createSquare` | [Workspace creation](workspace.md#create-a-square) returns the complete review. Submit its ID once to write and receive the new name. |
| `source / save / find` | Project-relative script paths. Map text via `region`, map saves via `Patch`. |
| `build` | Square name → one. Empty string → all. `full` → reuse eligible previous output. `clean` → fresh. [BuildResult](packing.md) |
| `play()` | Full build → fork local world → playtest window. Closing window stops child. |
| `cacheOpen` | true + latest output → `data/pack` under it. Otherwise picker, cancel → null. Call before [groups/inspect](cache.md). |
| `reveal()` | Opens latest output folder if present. |
| `dirty` | Synchronous notification controlling close confirmation. |

IPC `invoke('studio', op, arg)`, except `send('dirty', value)`. Main frame only. Concurrent invokes during open reject. Worker `{id, op, arg} → {id, value} | {id, error}`. Await project open before project operations.
