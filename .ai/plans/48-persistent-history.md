# Resume unsaved work after restart

Persist unsaved map work in editor user data so a crash or intentional restart need not erase the last editing session.

Read `docs/ai/state.md` and `packages/core/store.ts`. The current map history holds up to 100 frames in memory. Keep recovery independent of Content saves.

## Implementation

- Checkpoint committed gestures, selection, undo and redo position, affected map baselines and linked patches. Debounce writes and replace checkpoints atomically. Trim the oldest undo steps first. Always retain the latest draft.
- Key by canonical project path and revision. On reopen, compare baseline fingerprints and offer Resume, Inspect or Discard. For conflicts, expose a recoverable diff without silently applying it.
- Clear recovery data after confirmed discard. Advance baselines after successful saves. Keep explicitly retained drafts through normal shutdown and never store credentials or playtest state.

## Acceptance checks

Edit twice, undo once, restart and verify both the draft and redo operation. Test a linked island, a changed file, a corrupt checkpoint and switching projects. Confirm restoring a draft writes nothing to Content.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
