# Balance training progression

Add a progression worksheet for revision 289 Woodcutting. Help designers see how changing one tree’s level requirement or XP reward affects training between two levels.

Follow `scripts/skill_woodcutting/scripts/woodcut.rs2` in Content to the `woodcutting_trees` rows and compare the runtime’s XP thresholds and storage units.

## Implementation

- List tree symbols, unlock levels and rewards with links to source. Let the user enter starting XP, target level and an optional measured actions-per-hour rate.
- Calculate successful actions needed using integer XP units and ceiling division. Mark unavailable methods and zero rewards. Label time estimates with their assumed rate.
- Allow edits only to recognized literal level and reward fields. Recompute the comparison immediately and review a minimal source diff. Keep runtime level curves and new skill IDs outside this feature.

## Acceptance checks

Check exact thresholds, one unit short, already at target, missing rates and rounding. Edit a reward, recompile and compare the XP gain for one successful chop in Play with the worksheet.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
