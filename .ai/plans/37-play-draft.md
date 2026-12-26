# Play an unsaved draft

Add Play draft alongside Play for revision 289. Let users test an experimental edit, close the game and keep editing the same unsaved draft.

Read `packages/packer/full.ts`, `apps/desktop/worker.ts` and `docs/ai/state.md`. Full builds already copy saved Content to a private stage. Normal builds should keep their current save gate.

## Implementation

- Capture an immutable snapshot of the active map, linked patches or current source draft. Include pending ID allocation. Label the test with a draft version.
- Copy Content first and apply checked patches exclusively inside the private stage before compilation. Validate original text against disk and reject stale or incomplete batches. Avoid sharing mutable outputs with saved builds.
- Show compilation errors against the relevant draft and preserve undo, selection and the dirty flag. Keep the test visibly separate from saved exports and discard temporary outputs after closing.

## Acceptance checks

Move a tree, play the draft, verify the new location and discard it. Check original file bytes and a normal Play. Test a linked island, a bad script, a conflict and closing during compilation.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
