# Transfer maps between revisions

Add a map transfer wizard for moving one JM2 square from a supported source revision into a different existing Content project. Begin with a 289 to 291 example.

Read `docs/ai/revisions.md`, `packages/formats/map.ts` and `packages/packer/build.ts`. Changing the World revision selector only changes interpretation. Numeric asset IDs may differ between projects.

## Implementation

- Open the source read-only and use the current project as destination. Show both detected revisions. Map scenery, NPCs, items and floors by symbol, honoring the floor ID offset and zero sentinels.
- List missing or ambiguous matches with counts and explicit replacement choices. Block unresolved references. Preserve placement shapes, rotations, stacks, flags and heights.
- Target an existing destination square. Review the replacement diff, validate against destination IDs and pack in a disposable stage before save. Keep scripts and whole-project conversion outside this workflow.

## Acceptance checks

Use paired fixtures with shuffled IDs and identical symbols. Compare visible placement identities after reload. Test missing floors, an out-of-range replacement, stale destination and transfer involving 245.2. Confirm source files remain unchanged.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
