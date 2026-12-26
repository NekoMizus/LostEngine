# Back up and restore saved changes

Add automatic local backups for saves made through LostEngine. Make it possible to reverse a saved island, including its scripts, registrations and ferry changes, after restarting the app.

Inspect `Workspace.save` in `packages/core/project.ts` and the file guards in `packages/core/files.ts`. A map-only snapshot misses related writes.

## Implementation

- After all conflict checks, capture exact prior bytes once per touched path, including pack allocations. Record project identity, revision, time and expected resulting content fingerprints in editor user data.
- Publish one restore point per successful batch. Report snapshot failures before writing and keep failed transactions distinguishable. Retain the last 20 successful batches per project by default.
- Offer a history list with affected paths and a restore diff. Revalidate current files, refuse unexpected external changes and back up the restore itself. Avoid deleting newly added files that were subsequently modified.

## Acceptance checks

Save an island, restart, restore and compare all original bytes. Test a changed script, interrupted backup, partial write, retention limit and project isolation.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
