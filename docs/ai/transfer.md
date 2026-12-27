# Map transfer

`packages/core/transfer.ts` · [Desktop](desktop-api.md) · [Example](../humans/projects.md#transfer-a-map-square)

1. `pickTransfer()` opens a native Content picker. The worker binds a read-only source to the current workspace. Reject equal or nested roots. Return `{root, revision, maps}` or null on cancel. Preserve numeric 245.2.
2. `matchTransfer('m50_50','m50_50')` requires existing source and destination names. Snapshot both JM2 files, loc/npc/obj/flo packs and destination map.pack except on 225. Return `{id, from, to, rows, options}`. A row groups all uses of one kind and source pack ID. Exact unique symbols match automatically.
3. `previewTransfer(matches.id, choices)` accepts only unresolved row keys mapped to existing destination pack IDs. Resolve missing IDs, duplicate source registrations, missing symbols, case ambiguities and overflows explicitly. Destination registrations must pass strict [ID parsing](content-formats.md#ids-and-sources).
4. [Remap](maps.md) only the ID tokens. Underlay pack IDs 0–173 and overlay IDs 0–254 serialize as ID + 1. Missing floor layers have no reference. Scenery 0–32766 and NPCs/items 0–65535 keep zero as an ordinary ID.
5. Recheck inputs, validate the patch and run [MapBuild](packing.md#mapbuild-run) on the destination registrations and candidate text in a private stage. Remove the stage on success or failure. Review `{id, patch, bytes, streams}`.
6. `saveTransfer(review.id)` consumes the latest review, rechecks both snapshots and saves the worker-held patch through [Workspace.save](workspace.md). Returns the square name. Reload the destination. `closeTransfer()` or project activation drops the session.
