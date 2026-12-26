# Edit crafting recipes

Build a recipe editor for the 289 gem cutting table. Let a designer adjust the level and experience for one gem while seeing the input, output and animation.

Read `scripts/skill_crafting/configs/gem/gem.dbtable`, `gem.dbrow` and the consuming `scripts/skill_crafting/scripts/gem/uncut_gem.rs2` in Content.

## Implementation

- Discover rows by table identity. Resolve item and sequence symbols and show optional success rates and failure messages only when the schema supports them.
- Keep source units visible. Derive player-facing experience from the runtime conversion and distinguish rewards on success and failure. Validate required fields, indexed input uniqueness and valid rate pairs.
- Write the selected row only using the source review workflow. Preserve unknown columns and repeated values. Leave unrelated recipe formats in the existing source editor.

## Acceptance checks

Change `diamond_cutting` in a disposable copy. Verify the diff excludes neighboring gems, compile and check crafting just below and at the new level. Test invalid outputs and a recipe with optional failure fields.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
