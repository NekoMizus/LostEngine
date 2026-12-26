# Create a timed checkpoint minigame

Add a revision 289 minigame wizard for a solo timed checkpoint run. Let the user mark a start, ordered checkpoints, a finish and a return tile on the map.

Inspect `scripts/minigames/game_agilityarena/` in Content for event, timing and variable conventions. Use existing interactable scenery and generate dedicated variants where handlers would conflict.

## Implementation

- Configure the time limit, checkpoint order and completion message. Preview the course and check duplicate targets, missing assets and invalid return tiles.
- Generate per-player progress and timing logic. Reject skipped checkpoints and repeat finishes. Reset safely after timeout, abandonment or logout. Keep team matchmaking and prizes outside this first course.
- Review all map placements, source sections and variable allocations as one batch. Show how to start and stop a test run.

## Acceptance checks

Complete the course in order and verify the elapsed time. Test an early finish, missed checkpoint, timeout, repeated start and logout. Confirm a second player has independent progress and failed writes leave no partial course.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
