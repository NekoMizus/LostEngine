# Workspace

`packages/core/project.ts` · worker-owned · types in `packages/core/api.ts`.

```ts
new Workspace(root: string, revision?: number, backups?: string)
project(login?: Point): Project
region(name: string): Region
squares(names: string[]): Region
source(file: string): string
find(symbol: string): Match[]
checkPatches(patch: Patch | Patch[]): { patches: Patch[], ids: ReturnType<typeof mapIds> }
save(patch: Patch | Patch[]): void
build(name: string, output: string): BuildResult

type Region = Record<string, Square>
type Match = { file: string; line: number; preview: string }
type Patch = NewScript | { file: string; before: string; after: string; allocate?: { symbol: string; id: number }; create?: never }
```

`squares(names)` parses only the listed project squares once per unique name. Unknown names reject. `region(name)` uses it for the initial 3×3 window.

## Project

- `root` canonical, `revision` numeric, `maps` square names, `labels` name/x/z, `files` indexed script paths.
- For [empty landscapes](projects.md), `start?: Point` sets editor focus. Pass the local player origin as `login`. Nonempty `playIssues` disable Play and also appear in diagnostics.
- `catalog` kind → [Definition](definitions.md)[], `nextIds` kind → next ID, `diagnostics` strings.
- `models / textures / animations` symbol → Uint8Array. `animationIds` Map symbol → ID. Main adds `canCompile? / canPlay?`.
- 289 adds `npcSymbols?: Set<string>` from npc.pack and `npcHandlers?: { trigger: string; target: string; file: string; line: number }[]` from single-line .rs2 trigger headers (1-based, excluding comments). Refresh on project reload. Index player NPC action slots 1–5 plus `ai_opplayer2`, `ai_applayer2`, numbered AI queues, spawn, despawn and timer. See [action lookup](definitions.md#visual-npc-editor-289) and [combat lookup](definitions.md#monster-combat-289).
- 289 adds `dialogueIndex?: DialogueIndex` for [NPC dialogue](definitions.md#npc-dialogue-289). `labels` lists RuneScript label declarations with target, file and 1-based line. `expressions` is a set of `.mesanim` symbols with all four length entries. Refresh on reload.
- 289 adds `itemIndex?: ItemIndex` for the [item editor](definitions.md#visual-item-editor-289) and NPC combat. It maps constant names to text, parameter symbols to types and reference kinds to symbol sets. The obj set includes pack-only names. Refresh on reload.
- 289 indexes `pack/synth.pack` in `catalog.synth` for [spell effects](definitions.md#combat-spell-effects-289). Each entry has the packed ID, symbol, 1-based pack line and `fields.path` for the matching file under `synth/` or an empty string. The pack is available via `source` for read-only inspection. The [sound library](media.md#audio-libraries) loads binary effects on selection.
- 289 adds `shopIndex?: ShopIndex` for [shop stock](definitions.md#shop-stock-289). `objects` maps obj.pack symbols to IDs. `scripts` indexes standard shop procedures and single-line direct `~openshop` calls with literal inventory symbols, optional NPC handler targets, raw pricing arguments, file and 1-based line. Follow one same-file procedure or label from an NPC handler. Refresh on reload.
- `project()` populates in-memory SQLite sources. Close `ws.index` when replacing workspace or ending tests.
- `find` case-sensitive substring, ≤128 input chars, ≤200 results ordered by file then line (1-based), trimmed preview ≤180 chars. Empty/overlong query → [].

## Create a square

```ts
type SquareOptions = { x: number; z: number; preset: 'grass' | 'ocean'; label?: string }
type SquareReview = { reviewId: string; name: string; patches: Patch[] }
previewSquare(options: SquareOptions): SquareReview
createSquare(reviewId: string): string
```

- Preview validates square indices against `mapCodec(revision).maxSquare` (255), checks the index and disk, resolves current floors, parses and encodes the [JM2](content-formats.md). No writes. The first patch describes the new file with empty `before`. Remaining patches describe appends.
- Only the latest review in this workspace is valid. Commit consumes its ID, regenerates and compares the batch, stages the JM2, saves supporting files and publishes the map by exclusive hard link. On failure restore matching writes in reverse order. Never pass square creation patches to `save`.
- For an unused location, call `const review = ws.previewSquare({ x: 36, z: 47, preset: 'ocean' })` and display `review.patches`. After confirmation, `ws.createSquare(review.reviewId)` returns `m36_47`. The editor reloads and focuses the plane-0 center.

## Create a script

```ts
type ScriptOptions = { folder: string; filename: string } &
  ({ template: 'blank' } | { template: 'procedure'; name: string })
type NewScript = { file: string; create: true; before: ''; after: string; allocate?: never }
scriptFolders(): string[]
prepareScript(options: ScriptOptions): NewScript
```

- `scriptFolders()` lists `scripts` and existing unlinked subfolders, including empty ones. Pass a separate filename with 1–210 ASCII letters, digits, underscores or hyphens and optional lowercase `.rs2`. Reject device names, links, traversal and occupied names ignoring case.
- `ws.prepareScript({folder:'scripts', filename:'sample', template:'procedure', name:'sample_proc'})` returns a draft with `[proc,sample_proc]` and `return;` on separate LF-terminated lines. Names match `^[A-Za-z_]\w*$`. Blank gives empty text. No disk or index changes.
- Review the final `after`, then pass the patch to `save` alone or in a batch. Allow one creation per path, UTF-8 ≤16 MiB. Recheck the destination before exclusive hard-link publication. Rollback removes only matching file identities and text. Success updates sorted `files` and the SQLite index. Later edits use ordinary update patches.

## Create gameplay

[Gameplay design](gameplay.md) covers the shared `previewGameplay` and `createGameplay` transaction for travel routes, patrols, cutscenes, checkpoint courses, [boss encounters](boss.md) and [custom skills](skill.md) in revision 289.

## Create a quest

```ts
type QuestReview = { reviewId: string; file: string; patches: Patch[] }
previewQuest(options: QuestOptions): QuestReview
createQuest(reviewId: string): string
```

- Revision 289 only. Preview [delivery quest options](definitions.md#delivery-quests-289) without writing. Display the entire batch. Only the latest quest review in the workspace is valid. Pass its ID to `createQuest`, never its patches to `save`.
- The worker prepares a blank script in the selected folder and a matching permanent variable under `scripts/general/configs`. Both directories must exist. Allocate the next ID in `pack/varp.pack` and check varp, varbit, varn and vars declarations and packs. Ordinary script creation remains restricted to RuneScript.
- Journal mode extends the standard `questlist.if` scroll layer and inserts a colour refresh in `[proc,update_questlist]`. Append IDs to `pack/interface.pack` and insert them after the last quest list component in `pack/interface.order`. Reject unsupported layouts. Request a new review with `journal: false` for explicit dialogue-only creation.
- Commit consumes the ID, checks ownership and regenerates the batch from disk. Require identical patches. Publish the new script last with exclusive creation. Disk writes and source indexing share guarded rollback. Success returns the script path. Reload to refresh the catalog.

## Update existing files

1. Read `before` via `source(file)` or `region(name)[name].source`. Preserve exact text.
2. `file` ∈ `project.files`, `maps/labels.txt` or `maps/<known square>.jm2`. Map save parses `after` with current pack IDs. [Allocation](definitions.md) for scripts only.
3. `packages/core/files.ts` rejects paths outside root, links, non-files, invalid UTF-8, NUL and reads >16 MiB. `save` requires valid UTF-8 `after` of at most 16 MiB without NUL.
4. Map edits and allocations check opening fingerprints for loc, npc, obj and available flo/map ID files. Recheck before committing, using the proposed text for packs written by the batch. `saveFile(root,file,before,after)` checks current text before temp write and before rename. A conflict rejects the batch. [Review a merge](shared.md) or reload and reapply. Script save updates SQLite. UI reloads project after script save.

A batch checks all files and parses maps with the proposed IDs before writing. For repeated files, each `before` must match the previous `after`. On failure, earlier writes are rolled back in reverse order with conflict checks. Inspect any files listed in a rollback error. [Island example](islands.md).

Desktop passes the SQLite path for [automatic backups](backups.md) as `backups`. Direct workspaces without this argument skip journaling. Direct `Workspace.build` handles one square or empty string only. Worker intercepts `full` and `clean`.
