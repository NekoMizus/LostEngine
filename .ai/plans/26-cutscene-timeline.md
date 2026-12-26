# Direct a short cutscene

Create a 289 cutscene timeline for a short scripted scene triggered by an NPC interaction. Let a designer preview a camera move, a line of dialogue and a return to normal control.

Inspect `cam_moveto` and `cam_lookat` usage in Content’s `scripts/quests/quest_mm/scripts/quest_mm.rs2`. The editor viewport is orthographic, so distinguish its preview from the client camera.

## Implementation

- Place camera and look targets on the map. Edit heights, durations and delays in game units. Validate loaded area bounds and conflicting actions.
- Support play, pause, scrub and reset in the editor. Restore the previous editor camera on exit. Keep the preview independent of the map draft.
- Generate a named RuneScript sequence in a reviewed source section with an explicit termination path. Restore camera and player control on completion and supported interruptions.

## Acceptance checks

Compile a two-shot example and trigger it twice. Check ordering, timing and restored movement. Test invalid coordinates, cancellation and reopening a draft without moving scenery or the player.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
