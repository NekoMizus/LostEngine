# Resolve concurrent edits

Add external change detection and a three-way merge review for shared Content folders. Handle two designers editing different parts of the same square without requiring a hosted service.

Start with `packages/core/files.ts` and `Workspace.save`. Keep existing optimistic conflict checks. Use the opened baseline, unsaved draft and latest disk version as three separate inputs.

## Implementation

- Watch relevant files through the desktop worker and coalesce duplicate events. Offer reload for clean files. For dirty maps, compare terrain by tile and placements by complete tile stack per layer.
- Merge independent changes in a preview. Show conflicts with base, local and incoming values. Treat ambiguous duplicate rows, script conflicts and linked ID allocations conservatively. Never guess their ownership.
- Allow users to pick a side per conflict, review the resulting diff and save against the latest baseline. Restart review if disk changes again. Leave live cursors and network synchronization outside this feature.

## Acceptance checks

Use two workspaces on one disposable copy. Test independent tiles, a shared stack, a third concurrent save and an externally deleted file. Cancel must preserve the original draft.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
