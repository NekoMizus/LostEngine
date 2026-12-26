# Draw NPC patrol routes

Add a 289 patrol tool that lets a builder select a stationary NPC spawn, draw a walking route and assign wait times at each waypoint.

Inspect `scripts/npc/scripts/npc_walk.rs2` and the project’s existing NPC movement handlers. A JM2 NPC record holds a type and location. Keep patrol logic in supported scripts.

## Implementation

- Capture ordered points on one plane with loop and reverse modes. Draw direction arrows and numbered stops. Warn about blocked segments, unknown neighbors and unreachable turns.
- Use a dedicated NPC variant for the selected spawn when its original is shared. Generate a movement handler using verified runtime walking and timer behavior. Pause during combat and resume at a reachable stop.
- Show the changed spawn, definition and script in one review. Refuse conflicting handlers. Avoid teleporting through obstacles to recover a stuck walker.

## Acceptance checks

Set a three-stop loop on one of two identical NPCs. Compile and watch two circuits, including a wait and an interruption. Verify the other NPC is unchanged and removing a waypoint updates the route.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
