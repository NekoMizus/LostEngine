# Edit several map squares in one session

Implement multi-square drafts in LostEngine. Let a builder edit both ends of a bridge, revisit either end, then review and save the work together.

Start in `packages/core/store.ts` and `tests/stream.test.ts`. The viewport already streams neighbors. The active square alone owns the ordinary map draft and baseline.

## Implementation

- Keep baselines and modified squares keyed by map name. Pin dirty squares during eviction and ignore late reads that would overwrite a draft.
- Let navigation change focus without prompting. Keep the existing review gate for source edits, project changes, builds and Play. List dirty squares with a jump action.
- Record affected maps and selection per undo step. Use one chronological history across navigation. Recompute dirty state against the last successful save.
- Review one diff per file and submit one `Workspace.save` batch. Merge linked island edits against current drafts or surface a conflict. Preserve drafts on failure. Leave individual brushes clipped for now.

## Acceptance checks

Edit A, edit B, pan far away and return. Undo B, redo, save and reopen both. Simulate an external change to B and verify A stays untouched. Test discard and the linked Port Sarim save.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
