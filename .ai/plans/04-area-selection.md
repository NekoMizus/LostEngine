# Select and copy rectangular areas

Add a rectangle tool for copying, moving and rotating a region of one square. Let builders reproduce a furnished cottage without picking every object separately.

Extend `packages/editors/world.tsx` and `packages/core/tools.ts`. Existing group copy handles scenery only. Keep its shortcuts working outside rectangle mode.

## Implementation

- Drag inclusive bounds on the active plane. Show dimensions and counts. Offer independent toggles for floor materials, terrain blocking, scenery, NPCs and items. Default to floors and scenery. Keep destination elevations.
- Capture relative positions, overlay shapes and angles, item counts and stacked entries. Rotate around a visible anchor in quarter turns and preview the whole footprint.
- Replace selected floor fields only. Append copied placements and warn about overlaps. For moves, clear selected source data first in a temporary snapshot so overlapping moves are deterministic.
- Reject out-of-bounds edits as a unit. Apply one history entry, support repeated paste and clear the selection on Escape.

## Acceptance checks

Copy a 3×5 room and rotate it into a 5×3 footprint. Check floor orientation, unselected flags, duplicate spawns and undo. Exercise overlapping moves and a boundary rejection with no partial edits.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
