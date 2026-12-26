# Design NPCs visually

Build a dedicated NPC inspector for revision 289. Let a designer clone a character, choose existing body parts and preview the result before placing a spawn.

Read `packages/editors/source.tsx`, `packages/editors/animation.tsx` and `docs/ai/definitions.md`. Reuse existing NPC duplication and ID allocation.

## Implementation

- Group fields by identity, numbered models, recolors, actions, idle and walk sequences, base stats and respawn rate. Resolve references by symbol. Show missing links without erasing them.
- Update the preview from the unsaved draft without mutating cached models. Highlight which actions have matching scripts and explain that action text alone cannot implement behavior.
- Keep unknown parameters, repeated lines and comments. Offer raw source and distinguish editing a shared NPC from saving a new copy. Leave combat logic in RuneScript.

## Acceptance checks

Clone a character, change one model and action, and compare previews. After saving, verify a single new ID, an unchanged original and successful spawn placement. Test missing sequences, duplicate names and a 289 compile.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
