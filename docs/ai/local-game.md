# Local game export

[Build contract](packing.md) · [Walkthrough](../humans/building-and-playing.md#export-a-local-game)

`window.studio.previewGame(): Promise<GameManifest>` runs a clean 289 full build under the temporary worker root. Reject unresolved landscape checks. Keep its snapshot in the worker until export, dismissal, the next review, project open or shutdown.

`exportGame(id)` opens a native save picker. Pass the reviewed manifest ID. Returns the new directory path or `null` on picker cancellation. Occupied destinations, project paths and linked parents fail. Copy exclusively, verify every entry and remove a partial export on failure. `discardGame(id)` drops a matching snapshot.

- `packages/packer/inventory.ts` defines the fixed cache, server and raw files, including [compiled HUD data](hud.md#player-integration) in `data/hud.json`. `game.ts` converts the two map zone tables to coordinate rows under `data/zones/maps`. The runtime checks for that directory before loading the packed map store.
- `runtime.mjs` records the normal world, web and worker import graph, HUD player module, package metadata, dependency licenses, bzip2 WASM, notices, instructions and launcher in `dist/game-files.json`. Exclude the debug runtime, build state, logs, project sources, saves, client and keys.
- `manifest.json` has format `lostengine-local`, version 1, revision 289, platform, prerequisites, files and id. Each file records a relative path, byte count and SHA-256. The ID hashes the compact JSON body before adding id. This detects accidental corruption. Trust the origin of executable files separately.
- `node start.mjs /path/to/operator` checks the manifest and the supported 289 client's decimal BigInt public values against the supplied private key. Run only with trusted templates. Use an ephemeral working copy, a locked `players/` directory and production settings without source builds. SIGINT or SIGTERM asks the Engine to drain pending saves and stop.

For example, filter the review for `server/maps`. Expect both the packed store and its index. Startup after modifying either must report a size or checksum mismatch.
