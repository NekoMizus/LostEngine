# Configure monster combat

Add a combat view for an existing 289 NPC. Bring its relevant stats, combat parameters, animations and linked AI scripts together without requiring a general NPC editor.

Inspect `scripts/areas/area_alkharid/configs/alkharid.npc` and `scripts/npc/scripts/ai_spawn.rs2` in Content. Follow the selected NPC’s actual references before assigning meaning to a value.

## Implementation

- Expose editable base levels, hitpoints, bonuses, damage style, attack and defense sequences, sounds and respawn timing when supported. Label missing defaults and unresolved constants.
- Group repeated parameters by key while writing individual source rows. Compare current and draft values. Link to matching AI handlers and show which behavior is scripted.
- Preview linked attacks using existing animation playback. Keep arbitrary AI and boss phases in raw source. Warn that changes affect every instance of the definition.

## Acceptance checks

Change one attack animation and a defense bonus. Verify unrelated parameters and comments survive, stale saves fail safely and a local fight uses the new animation. Test an NPC with no combat handler.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
