# Desktop API

`packages/core/api.ts` · `window.studio: Desktop` · renderer only. `apps/desktop/{preload,main,worker}.ts`.

```ts
interface ContentProvider extends ArtProvider {
  open(mode: 'default' | 'choose' | 'reload' | number): Promise<Project | null>
  region(name: string): Promise<Region>
  squares(names: string[]): Promise<Region>
  scriptFolders(): Promise<string[]>
  prepareScript(options: ScriptOptions): Promise<NewScript>
  source(file: string): Promise<string>
  readHud(): Promise<HudSource>
  previewHud(draft: HudDraft): Promise<HudReview>
  saveHud(reviewId: string): Promise<string>
  previewGameplay(options: Design): Promise<GameplayReview>
  createGameplay(reviewId: string): Promise<string>
  previewQuest(options: QuestOptions): Promise<QuestReview>
  createQuest(reviewId: string): Promise<string>
  previewSquare(options: SquareOptions): Promise<SquareReview>
  createSquare(reviewId: string): Promise<string>
  save(patch: Patch | Patch[]): Promise<void>
  find(symbol: string): Promise<Match[]>
  build(name: string): Promise<BuildResult>
}
interface Desktop extends ContentProvider, LibraryAPI {
  pickTransfer(): Promise<TransferSource | null>
  matchTransfer(from: string, to: string): Promise<Matches>
  previewTransfer(id: string, choices: Record<string, number>): Promise<TransferReview>
  saveTransfer(id: string): Promise<string>
  closeTransfer(): Promise<void>
  pickRelease(field: keyof ReleaseFolders): Promise<string | null>
  release(action: ReleaseAction): Promise<ReleaseStatus>
  closeReleases(): Promise<void>
  previewGame(): Promise<GameManifest>
  exportGame(id: string): Promise<string | null>
  discardGame(id: string): Promise<void>
  pickTemplate(): Promise<Template | null>
  pickParent(): Promise<string | null>
  createProject(options: ProjectOptions): Promise<Project>
  cancelProject(): Promise<void>
  saveHistory(): Promise<SavePoint[]>
  previewRestore(id: number, file?: string): Promise<RestoreReview>
  restore(id: number): Promise<void>
  checkpoint(packet: Checkpoint, closing?: boolean): Promise<void>
  recovery(): Promise<Recovery | undefined>
  resume(id: string): Promise<Checkpoint>
  discardDraft(id?: string): Promise<void>
  onKeepDraft(listener: () => void): () => void
  gitChanges(): Promise<GitChanges>
  gitDiff(file: GitFile): Promise<GitDiff>
  onChanges(listener: (event: ExternalChanges) => void): () => void
  mergeInputs(patches: Patch[]): Promise<MergeReview>
  extensions(): Promise<Extensions>
  installExtension(): Promise<Extensions | null>
  editExtension(change: ExtensionChange): Promise<Extensions>
  listPrefabs(): Promise<Library>
  editPrefab(change: PrefabChange): Promise<Library>
  play(muted?: boolean, options?: PlayOptions): Promise<BuildResult>
  playControl(id: number, request: PlayRequest): Promise<PlayReply>
  onPlay(listener: (status?: PlayStatus, error?: string) => void): () => void
  cancelPlay(): Promise<void>
  pickCacheSource(): Promise<LegacySource | null>
  previewCacheCopy(archive: number, group: number): Promise<CacheCopyReview | null>
  exportCacheCopy(id: string): Promise<CacheCopyResult | null>
  closeCacheCopy(): Promise<void>
  cancelCacheCopy(): Promise<void>
  cacheOpen(last: boolean): Promise<CacheInfo | null>
  groups(archive: number): Promise<CacheGroup[]>
  inspect(archive: number, id: number, profile?: Js5Profile): Promise<CacheFile[]>
  scanCache(archives: number[], profile: Js5Profile): Promise<ScanResult>
  onScan(listener: (update: ScanProgress) => void): () => void
  cancelScan(): Promise<void>
  reveal(): Promise<void>
  dirty(value: boolean, mapDraft?: boolean): void
}
```

| Call | Contract |
| --- | --- |
| `open` | default resolves startup folder. choose prompts + persists. reload retains revision. number overrides profile. Includes [runtime capabilities](revisions.md#runtime-adapters). Cancel/missing current root → null. |
| `pickTemplate / pickParent / createProject / cancelProject` | [Project creation](projects.md) uses native picker paths retained by main. Creation activates the validated copy on success. |
| `pickTransfer / matchTransfer / previewTransfer / saveTransfer / closeTransfer` | [Transfer](transfer.md) uses a picker-bound read-only source and the active workspace as destination. Compare, preview, submit the review ID once. |
| `saveHistory / previewRestore / restore` | [Backups](backups.md) scoped to project and revision. Preview a saved batch before restore. |
| `checkpoint / recovery / resume / discardDraft / onKeepDraft` | [Map recovery](recovery.md) in user data. Recheck checkpoint ID on resume or confirmed discard. |
| `gitChanges / gitDiff` | [Read-only Git](git.md) rooted at the open Content folder. |
| `onChanges / mergeInputs` | [Folder notifications and merge review](shared.md). Dispose subscriptions on unmount. |
| `extensions / installExtension / editExtension` | [Local inspector manifests](extensions.md). Install uses the native file picker. |
| `region('m50_50')` | [Workspace](workspace.md) returns available 3×3 squares keyed by name. |
| `squares(['m50_50'])` | Reads only requested project squares. Returns a Region keyed by unique name. Unknown names reject. |
| `pickAsset / previewArt / saveArt` | [Art review](art.md) for revision 289. The worker holds the binary and consumes one review ID on save. |
| `LibraryAPI` | [Asset library](asset-import.md) for browsing and imports. `convertAssets` stages JS5 artwork in the worker. `chooseAssets` records decisions. Only `applyAssets` writes an approved import. |
| `spriteList / sheet / media / audio / references` | [Media](media.md) paths, frame pixels, library entries, selected audio and links. |
| `readHud / previewHud / saveHud` | [Minimap HUD](hud.md) layout, bindings, scripts and per-character preference IDs. |
| `previewGameplay / createGameplay` | [Gameplay design](gameplay.md) accepts map activities including [custom skills](skill.md), plus [boss encounters](boss.md). Returns warnings, optional links and file diffs for revision 289. Submit the ID once to create the activity and receive the script path. |
| `previewQuest / createQuest` | [Quest creation](workspace.md#create-a-quest) reviews every file and ID for a 289 delivery quest. Submit its ID once to write and receive the script path. |
| `previewSquare / createSquare` | [Workspace creation](workspace.md#create-a-square) returns the complete review. Submit its ID once to write and receive the new name. |
| `scriptFolders / prepareScript` | List existing folders and prepare a [new script](workspace.md#create-a-script) without writing. Submit the edited creation patch via `save`. |
| `source / save / find` | Project-relative script paths. Revision 289 also permits `source('pack/synth.pack')` for read-only sound links. Map text via `region`, map saves via `Patch`. |
| `pickRelease / release / closeReleases` | [Managed releases](releases.md) folder selections, comparisons, staging and switches. |
| `previewGame / exportGame / discardGame` | [Local game](local-game.md) snapshot, native destination picker and cleanup. |
| `build` | Square name → one. Empty string → all. `full` → reuse eligible previous output. `clean` → fresh. [BuildResult](packing.md) |
| `listPrefabs / editPrefab` | [Prefab storage](#prefab-storage) scoped to the active project and revision. |
| `play` | [Local 289 or 291 playtest](playtesting.md). Replaces the previous world. Only `true` mutes all of its windows before navigation. Draft results omit the export path. |
| `onPlay / playControl` | Subscribe before starting. Use the current status ID for every command. Dispose the subscription on unmount. Only the editor main frame may issue these calls. |
| `cancelPlay` | Abort the active launch and stop the current world. For a running session prefer the ID-scoped `stop` command. |
| `pickCacheSource / previewCacheCopy / exportCacheCopy` | Native pickers for source, raw payload and new destination. [Offline 289 cache copy](cache-copy.md). Only the review ID returns from the renderer at export. |
| `cancelCacheCopy / closeCacheCopy` | Abort validation or staging (returns null), or clear the worker review on close. |
| `LibraryAPI` | [View, compare and import assets](asset-import.md) in a worker-owned session. |
| `cacheOpen` | true + latest output → `data/pack` under it. Otherwise picker, cancel → null. Call before [groups/inspect](cache.md). |
| `scanCache / onScan / cancelScan` | One JS5 [coverage scan](cache.md#coverage) per editor. Subscribe before scanning, dispose and cancel on close. Cancellation returns partial counts. |
| `reveal()` | Opens latest output folder if present. |
| `dirty` | Close confirmation. The second flag offers to flush map work before closing. |

IPC `invoke('studio', op, arg)`, except `send('dirty', value, mapDraft)` and event subscriptions. Main frame only. Concurrent invokes during open reject except checkpoint, transfer and cache cleanup, cache cancellation and creation cancellation. Worker `{id, op, arg} → {id, value} | {id, error}` and unsolicited `{changes}` or `{progress}`. Await project open before project operations.

## Prefab storage

`packages/core/prefab-library.ts` opens `prefabs.sqlite` under Electron user data on demand. The worker derives the canonical root and exact revision from the active workspace. No Content patches or map history entries.

- Both calls return `Library` with `entries: {id, name, design}[]` sorted by folded name and `warnings: string[]` for skipped corrupt or unsupported records.
- `PrefabChange` accepts `{kind:'create', name, design}`, `{kind:'rename'|'duplicate', id, name}` or `{kind:'delete', id}`. Create and duplicate assign a new UUID. Example after UI confirmation, `await window.studio.editPrefab({kind:'delete', id})`.
- Each edit uses one transaction. Reject missing targets, invalid [designs](state.md#prefabs), payloads over 16 MiB, empty or duplicate names and names longer than 80 UTF-16 code units. Trim before storage and compare lowercase names within the workspace scope.
