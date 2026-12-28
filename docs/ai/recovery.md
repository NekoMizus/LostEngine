# Recover unsaved map work

`packages/core/{checkpoint,recovery,team}.ts` · [Map state](state.md) · [Desktop API](desktop-api.md) · [Walkthrough](../humans/saving.md#resume-a-map-draft)

## Checkpoint

- `connectProjects()` subscribes to the store, including completed gestures, selection and undo/redo changes. Debounce 300 ms with a two-second maximum delay for continuous input. Suppress writes during save and rearm after failure. When undo returns to a clean map with redo steps, queue the checkpoint immediately before reporting the clean state to the desktop.
- `checkpoint(state)` projects only map state into `{root, revision, data, texts}`. `data` encodes the selection, current drafts with baseline and current text, linked patches and both ordered frame stacks. Numeric before/after references index `texts`. Retain active edits first, redo from the top, then newest undo frames within 24 × 1024² distinct text code units. A rejected redo frame leaves the remaining budget available for undo. Active edits can exceed the budget. Maximum 100 history frames.
- Worker validates scope, fields, references and source limits. Atomically replace `userData/draft-<sha256>.json.gz` using `withStagedFile`. Key input is `JSON.stringify([canonicalRoot, revision])`. Payload is `{version:1,time,registrations,packet}` with millisecond time and pack fingerprints. No play session, settings or other editor drafts.
- `dirty(value,mapDraft)` controls close confirmation. **Keep map draft** triggers `onKeepDraft`. Send `checkpoint(packet,true)`, then main closes after worker success. **Discard** removes the map checkpoint. A crash before a write can lose recent input.

## Reopen

`recovery()` returns `undefined` or `{id,time,patches,incoming,issues,undo,redo}`. Compare SHA-256 fingerprints of disk sources and the saved baselines, including linked script chains, ID registrations and clean squares used only in history. Parse the map snapshots and run `checkPatches`. Missing, stale or unreadable inputs disable resume. Expose the recovered diff and changed disk text where available.

`resume(id)` repeats checks including the compressed file digest. `unpack` reconstructs stacks and patches. Load selected squares, overlay parsed draft maps and restore the cursor without saving. For example, make two edits, undo once, keep the draft and restart. After Resume, one redo should restore the second edit. Confirmed `discardDraft(id)` checks checkpoint identity. After successful save the worker clears recovery. Subsequent undo uses the new saved baseline.
