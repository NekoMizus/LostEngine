# Design spell effects

Add a visual effects tab to the existing spell editor. Let a designer inspect and change each phase of a revision 289 combat spell.

Start with `magic_spell_wind_strike` in Content’s `scripts/skill_combat/configs/magic/magic_combat_spells.dbrow`. Follow its table and casting code for the meaning and units of each argument.

## Implementation

- Resolve cast and staff sequences, origin, projectile, target effects and sound references. Provide searchable pickers, timing fields and links to the underlying definitions.
- Animate a preview between two adjustable points using the existing model renderer. Label unsupported timing or missing assets. Keep basic spell fields available.
- Update the selected tuple in place. Preserve trailing parameters, unrelated rows and comments. Disable structured edits for unfamiliar variants and retain raw source access.

## Acceptance checks

Swap a projectile for another compatible one and verify the preview and diff. Compile and cast the spell. Check a missing animation, an invalid tuple and a noncombat enchantment with repeated conversion rows.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
