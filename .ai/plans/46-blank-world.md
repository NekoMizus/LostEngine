# Start a blank world

Add an Empty landscape preset to [new project](45-new-project.md). Build a small 289 map for sandbox editing using an existing Content template’s assets, scripts and pack definitions.

Reuse the terrain construction from [new map square](03-new-map-square.md). Explain that retained scripts may still refer to locations in the original world.

## Implementation

- Ask for a center square, a 1×1 or 3×3 layout, a starting tile and grass or ocean surroundings. Keep a walkable clearing around the start. Preview coverage and terrain borders.
- Generate only the requested map files in the new staging directory. Rebuild map labels and required map registrations for that layout. Preserve all non-map ID assignments.
- Focus the editor on the chosen start. Check actual login and respawn references before offering Play. Report unresolved dependencies and keep map-only projects editable when gameplay requires migration.

## Acceptance checks

Create both sizes, reopen, count four packed streams per square and check the center. Verify no original placements remain, the template is untouched and missing script destinations are disclosed before playtesting.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
