# Create a script-backed skill

Add a revision 289 wizard for a custom skill implemented in Content scripts. Provide a playable example such as surveying landmarks, with persistent XP, level thresholds and unlocks.

Inspect `src/engine/entity/PlayerStat.ts` in the local Engine. Built-in skill indices are fixed. Use a dedicated persistent player variable and a progress dialogue for this feature. Explain that the native Skills tab will remain unchanged.

## Implementation

- Configure a unique symbol, display name, increasing XP thresholds, one training interaction and a level-gated second action. Validate numeric bounds, required references and trigger ownership.
- Generate the variable registration and named RuneScript procedures for XP, level lookup and progress display. Award XP only after a valid action completes. Handle multiple level gains and the maximum level.
- Review all generated source and ID changes in one batch. Keep generated sections identifiable and prevent regeneration from overwriting edited code without review.

## Acceptance checks

Start at level one, train across two thresholds, unlock the second action and log back in. Verify independent players, interrupted training, XP cap behavior and unchanged built-in stats.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
