# Back up and restore Content saves

`packages/core/backups.ts` · [Workspace](workspace.md) · [Desktop API](desktop-api.md) · [Walkthrough](../humans/saving.md#restore-a-saved-batch)

Desktop supplies `userData/saves.sqlite` to `Workspace`. Scope by canonical root and exact numeric revision. Journal validated batches from `Workspace.publish` and `createSquare`, including new source files, map labels, pack allocations and binary assets. Unchanged text participates in conflict checks and consumes no restore point.

1. Coalesce ordered patches per path. Check the exact previous bytes and commit a `pending` batch before writing. `originals` stores the prior bytes, their SHA-256 digest and expected resulting digest. SQL NULL denotes absence. An empty BLOB denotes an empty file.
2. Run the normal guarded write. Check the resulting files before marking the batch `saved`. Keep up to 20 successful batches per scope. Prune the oldest already reversed entry first, otherwise the oldest save. Only a successful inverse counts. A thrown write triggers rollback and marks the batch `failed`. An interrupted process can leave a `pending` record. Only saved batches can be restored.
3. `saveHistory()` lists `{id,time,state,paths,restored?}`. `previewRestore(id)` verifies the files and returns text patches and per-path byte counts with binary flags. For batches over 20 paths the preview returns only file summaries. Call `previewRestore(id, file)` for one reviewed path. Text over 512 KiB combined shows byte counts. `restore(id)` consumes the current preview ID, rechecks scope and fingerprints and creates an inverse backup. Reload the project after success.

Preview and restore validate restored JM2 against the resulting LOC, NPC and OBJ registrations. When a pack loses or reassigns an ID, scan the other map files on disk for placements that still use it. Skip deleted squares and check replaced squares using their restored text. A conflict reports the map, line, ID and world position. Repeat the check before finalizing the restore so a late conflict triggers rollback. This check covers map placements only.

When the last use of an ID disappears from a map, `removed_ids` records the original symbol by batch, file, kind and ID. This prevents a later restore from bringing back the placement under a reused number. Pruning a batch also deletes its records. Older databases gain the table on open. Earlier batches still check ID presence but cannot verify a previous symbol that was never recorded.

For example, restoring an island reverses all files changed by that save, including the NPC pack. A modified supporting script blocks the whole restore. A new file is deleted only if it still matches its saved fingerprint. Exclusive links recreate missing files. Replacements use staged renames. A failure rolls back completed changes in reverse order with fresh checks.
