# Inspect and edit directional collision

Add an edge overlay that explains why movement is blocked between two tiles. Let users fix the responsible wall or terrain flag from that view.

Read `docs/humans/layers.md`, `tests/layers.test.ts` and the local 289 Engine’s `src/engine/routefinder`. Today the editor estimates scenery footprints and edits terrain bit 1.

## Implementation

- Derive movement edges from wall shape, rotation, definition properties, footprint and effective plane. Keep projectile and movement restrictions distinct. Mark unresolved definitions or missing neighbors as unknown.
- Draw blocked edges with direction indicators and a legend. Selecting an edge lists all contributing placements and flags. Jump to a specific stacked row.
- Offer existing terrain Block/Clear and wall rotate, replace or remove actions with preview and undo. Encode only supported JM2 changes. Explain when a shared definition controls blocking.

## Acceptance checks

Test straight and corner walls in every orientation, an open doorway, a bridge and overlapping blockers. Compare reference steps with a local 289 playtest. Clearing terrain must leave a wall’s restriction visible.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
