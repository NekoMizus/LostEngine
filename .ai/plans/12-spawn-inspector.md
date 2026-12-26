# Edit individual spawn properties

Make NPC and ground item spawns selectable and editable like scenery. A builder should be able to move one of two identical entries without deleting the other.

Inspect `packages/editors/panels.tsx`, `packages/editors/context.tsx` and `packages/formats/map.ts`. Clicking a spawn row currently removes it and new item stacks start at one.

## Implementation

- Use a row identity tied to the current square snapshot. Selecting a row opens fields for asset, position and plane. Give removal an explicit button. Add quantity for items and retain one as the placement default.
- Preview moves on the active square. Validate the destination, asset kind, per-tile count and JM2 byte range. Preserve existing zero counts on untouched rows. Recheck fishing restrictions.
- Apply changes in one undo frame. Keep respawn timing and NPC behavior in definitions or scripts.

## Acceptance checks

Move the second of two matching NPCs. Change a stack from 1 to 255, reject 256 and pack the item stream. Confirm selection alone is clean and undo restores the original row order.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
