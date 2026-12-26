# Design a phased boss encounter

Implement a two-phase encounter editor for a dedicated revision 289 boss NPC. Let a designer switch from a basic melee attack to a ranged attack below a chosen health percentage.

Trace `scripts/skill_combat/scripts/npc/` and `scripts/npc/scripts/ai_spawn.rs2` in Content. Reuse existing combat handlers, target validation and damage calculation where possible.

## Implementation

- Choose an NPC variant, threshold, attack presets, cooldowns, animations and transition message. Resolve all referenced assets. Preview the behavior at different hitpoint totals, including the exact threshold.
- Generate a dedicated handler with per-instance phase state. Enter phase two once, handle healing explicitly by retaining phase two, and reset on respawn. Preserve standard death, kill credit and drop behavior.
- Show linked definitions, scripts and allocations in one review. Reject conflicts with an existing custom handler. Keep ordinary monsters sharing a category unchanged.

## Acceptance checks

Compile and fight two instances independently. Check a large hit crossing the threshold, healing, lethal damage, target loss and respawn. Confirm one transition per life, correct attack timing and one death reward.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
