# Map packing and compilation

`packages/packer/{build,maps,full}.ts` · [CLI](commands.md)

```ts
idMap(root: string, kind: string): Map<string, number>
mapIds(root: string): Ids
mapNames(root: string): string[]
packMap(square: Square): Record<'m' | 'l' | 'n' | 'o', Uint8Array>
new MapBuild(root: string, revision?: number)
run(names: string[], output?: string, crcFile?: string): BuildResult
fullBuild(root: string, output: string, dist: string, revision?: number, previous?: string,
          options?: { prepare?: (copy: string) => void | Promise<void>, signal?: AbortSignal }): Promise<BuildResult>
verifyStore(src: string, file: string, revision = 289): BuildResult
type BuildResult = {
  squares: number; streams: number; bytes: number; verified: number
  output?: string; full?: boolean; log?: string; revision?: number
}
```

## MapBuild.run

Nonempty square names (`m50_50`). Parse with [IDs](maps.md). Omit output for validation. Existing output parent → new `maps-*` folder.

| Stream | Encoding |
| --- | --- |
| m terrain | 16,384 tile keys. Overlay, flags, underlay, height terminator. |
| l scenery | Sorted ID/key. Smart ID and key deltas, `shape*4+angle`, zero terminators. |
| n NPCs | BE16 tile key, byte count, BE16 IDs |
| o items | As n, byte quantity after each ID |

Writes individual streams, `server/maps`, `manifest.json` (size, signed CRC32, optional archiveId). 244+ adds m/l gzip. Historical file `key=crc` checks m/l only, all for 289, matching keys elsewhere. Mismatch throws. No CRC file → verified 0.

## fullBuild

[Runtime adapter](revisions.md#runtime-adapters) selects `dist/engine289.mjs` or `dist/291/engine291.mjs`. Private `project-*` stage with copied Content. Reuse previous `data/pack` only with `.build/state` and matching `stage.key` (canonical project, revision, adapter version and compiler digest). Worker resets reuse on root or revision change. `clean` skips reuse.

Await the build. The worker awaits optional `prepare(copy)` on the copied Content directory before compilation. Resolve [the HUD](hud.md) after preparation on every full build, including incremental builds. Write `data/hud.json` separately from the map store. [Playtesting](playtesting.md) uses it to check drafts and saved inputs. Cancellation stops the compiler and waits for exit before deleting the stage. The bundled RuneScript compiler runs in a worker thread of that process.

Compiler timeout 240 s. `verifyStore` replays append/delete records and compares all four streams per square against fresh JM2 encoding. Require the ready marker and reject extra active streams. Success → `full: true`, `revision`, `data/pack`, `build.log`. Failure removes stage.
