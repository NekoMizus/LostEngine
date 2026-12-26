# Generate connected dungeons

Implement a dungeon generator for a selected rectangular area of an existing square. Give the builder a repeatable layout with an entrance, rooms and a reachable exit.

Use `packages/core/island.ts` as an example of separating generation from Content edits. Reuse the island preview workflow and connectivity tests in `tests/island.test.ts`.

## Implementation

- Accept seed, room count, room size range, corridor width and floor and wall assets. Keep the initial generator on one plane. Reserve a perimeter for walls.
- Place nonoverlapping rooms, connect them with corridors and flood-fill the walkable cells. Return a useful error if the requested layout cannot fit within a bounded number of attempts.
- Preview entrances, wall orientations, reachable area and conflicts. Refuse to overwrite occupied cells. Allow reseeding without modifying the draft. Leave scripted stairs and encounters for separate work.
- Commit floors, blocking and scenery as a single undoable change.

## Acceptance checks

For fixed settings, compare two generated drafts byte for byte. Check every room is reachable, the boundary stays sealed except at entrances and outside tiles remain unchanged. Save, pack and walk the route.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
