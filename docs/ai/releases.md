# Managed 289 releases

[Operator walkthrough](../humans/releases.md) · [Game export](local-game.md) · [Compilation](packing.md)

`window.studio.pickRelease(field)` uses native directory pickers for `installation`, `operator` and `releases`. Cancellation returns null. Worker-held paths and reviews expire on `closeReleases()` and project changes. Pass the last `ReleaseStatus.reviewId` for mutations.

```ts
const review = await window.studio.release({kind: 'preview'})
const staged = await window.studio.release({kind: 'stage', reviewId: review.reviewId})
// The active ID has not changed. Only after the operator chooses to switch:
await window.studio.release({kind: 'activate', reviewId: staged.reviewId})
```

- `inspect` returns active, previous, staged IDs, members, running and available bytes. `preview` also compiles a private snapshot. `select` with `id` checks an existing release. Both return a candidate diff by SHA-256. `rollback` tests and switches to previous.
- `packages/packer/managed.ts` validates the operator's `server.json` and external [client inputs](local-game.md). Compare the installed runtime entries with the trusted editor build. Never import the selected installation in the editor.
- `packages/packer/releases.ts` checks free space, copies the fixed `gameData` list including [compiled HUD data](hud.md#player-integration), verifies, probes and publishes a read-only `release-<id>/` under the selected releases directory. `release.json` has format `lostengine-release`, version 1, revision 289, runtime fingerprint, files and id. Hash the compact body excluding id with SHA-256. The runtime hash covers the local export's non-data entries. Each data entry has file, bytes and sha256.
- The trusted `dist/check-world.mjs` starts an ephemeral production world without real saves or a client template. Expect 40 bytes from loopback `/crc0` and clean shutdown within 60 seconds. Remove temporary files after exit. Repeat before each switch.
- Hold `service.lock` by exclusive creation before reading the active pointer through service exit or switch completion. The launcher also locks the player directory. Reject stale reviews. Publish `active.json` by sibling rename with `{version:1,active,previous?}`. Switching never rewrites releases, configuration or saves. The locks require cooperation from the service manager.
