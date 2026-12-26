# Inspect live players and NPCs

Add a read-only Entities panel during a local 289 playtest. Let the user find a nearby NPC or player, track movement and center the editor camera on its current tile.

Start at `apps/desktop/playtest.ts` and `apps/desktop/play.mjs`. Keep the existing startup address exchange and add typed messages scoped to the current child process.

## Implementation

- Sample a bounded area at a low rate. Send only runtime identity, public display name, type, position, plane, movement state and available health information. Exclude login and account data.
- Keep live markers separate from JM2 spawn records. Show a definition link where available. Distinguish moving, despawned and newly reused indices.
- Pause sampling when hidden. Drop stale messages after a build or project change. On disconnect, remove overlays and leave selections, undo history and map drafts untouched.

## Acceptance checks

Follow a moving NPC, compare its starting tile, then test despawn and index reuse. Verify a player can be tracked, no map files change and closing Play stops all requests.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
