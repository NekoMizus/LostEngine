# Review concurrent map edits

`packages/core/{shared,merge}.ts` · `packages/editors/shared.tsx` · [Desktop API](desktop-api.md) · [Walkthrough](../humans/projects.md#merge-a-shared-square)

- `watchProject` watches Content directories recursively, coalesces events for 250 ms and suppresses editor writes by expected fingerprint. Dispose on switch or shutdown. `onChanges` delivers `{root,revision,files}`. Filter by active scope. A clean workspace can reload. Notifications are advisory.
- `mergeInputs(draftPatches())` returns `{maps,related,problems}`. Each map contains `file`, opening `before`, local `after` and fresh `incoming`. Check related patches and registration baselines via `Workspace.checkPatches`. Block removed or unreadable maps, changed linked sources and ID conflicts.
- `mergeMap(input, choices)` groups [JM2](maps.md) records by section and tile key. Compare parsed terrain or complete ordered LOC, NPC and OBJ stacks independently. Preserve incoming formatting on untouched rows. Different tiles merge automatically. For example, independent changes to terrain and scenery on the same tile can both survive.
- Conflicting edits and ambiguous duplicate stacks require an explicit `local` or `incoming` choice keyed by conflict ID. Display all three source versions. The result patch uses `incoming` as its new baseline. Show the final diff before applying. Never mutate the live drafts during preview.
- A later file event invalidates the preview. Restart with fresh inputs and empty choices. Submit all patches including unchanged map baselines to the guarded [save](workspace.md#update-existing-files). On rejection restart comparison and keep the local draft. On success reload the project. No hosted service or sync protocol.
