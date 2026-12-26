# Preview walking routes

Add a route tool that lets a builder click a start and destination, then see the route, distance and first blocking obstacles without saving.

Use the movement rules from [directional collision](10-directional-collision.md). Compare behavior with `StepValidator.ts` and `PathFinder.ts` under the local 289 Engine’s `src/engine/routefinder`.

## Implementation

- Search a bounded neighborhood of loaded squares on one effective plane. Handle eight directions, diagonal corner checks and footprints of one or two tiles. Expose a search limit and distinguish unknown territory from an unreachable target.
- Draw the route above terrain with start and end markers. Clicking a failed step shows the blocking contributor. Refresh after edits and undo. Escape clears the overlay.
- Keep this analysis read-only. Document the limits around dynamic doors, NPCs, teleports and scripted movement.

## Acceptance checks

Check a straight path, a blocked diagonal, a two-tile actor at a narrow gate and a route across a square seam. Open a gap and verify the path updates. Compare a known 289 route in Play.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
