# Compare combat outcomes

Build a reproducible combat calculator for revision 289 basic melee. Help designers compare the same player loadout against two variants of an NPC.

Trace the actual formulas in Content’s `scripts/skill_combat/` and the NPC’s combat parameters. Document the supported style and calculation order, including integer rounding.

## Implementation

- Select equipment, player levels, attack style and NPC. Show effective attack, defense, max hit and interval with links to source values. Mark unsupported modifiers such as special attacks explicitly.
- Compute hit probability and expected damage. Run seeded trials in a worker to estimate fight duration and its spread. Cap trials and ticks, support cancellation and report unwinnable configurations.
- Compare saved and draft values side by side. Keep the tool read-only and show assumptions about healing, movement and retaliation.

## Acceptance checks

Check deterministic fixtures and boundary rolls against the 289 formulas. Verify repeatable trials, zero damage and a missing bonus. Compare representative outcomes with a local playtest and label estimates clearly.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
