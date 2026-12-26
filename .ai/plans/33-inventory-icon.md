# Compose item inventory icons

Add a live inventory icon view to the 289 item inspector. Let a designer frame a weapon in its slot without repeatedly compiling small changes.

Inspect `scripts/skill_combat/configs/melee/2hswords.obj` in Content. Look up the client’s model projection and recolor order before mapping controls to definition fields.

## Implementation

- Render the inventory model at native icon resolution plus a nearest-neighbor enlargement. Provide drag rotation, pan, zoom and exact numeric controls for supported 2D angles and offsets.
- Show clipping and a before-and-after comparison on light and dark backgrounds. Explain unsupported client effects and unresolved models.
- Save only the changed `.obj` fields through the existing source review. Preserve wear models, equipment offsets, actions and unrelated definitions. Keep the output as client rendering parameters.

## Acceptance checks

Frame a sword, reset, change one angle and confirm only that field differs. Reopen and compare the icon with the local 289 inventory. Check missing models and extreme values without crashing the preview.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
