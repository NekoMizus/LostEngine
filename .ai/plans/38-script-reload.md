# Reload scripts during a playtest

Add Reload scripts to a running revision 289 test world. Let a designer save a dialogue edit and trigger it again with the same logged-in character.

Inspect `apps/desktop/play.mjs`, `runtime.mjs` and the local Engine’s `World.reload` and `ScriptProvider`. The playtest disables live reload. Build a narrow local integration for verified script-only changes.

## Implementation

- Compare saved inputs with the running build. Require a restart for map, ID, definition, client asset or incompatible script changes. Report which input prevented reload.
- Compile in a separate stage. Validate the candidate script set and switch it at a safe tick via child IPC. Preserve active execution frames or defer until idle. Keep the previous working scripts on any failure.
- Show the applied revision and errors. Serialize requests, reject stale responses after a restart and keep ordinary Play usable without the integration.

## Acceptance checks

Change an NPC greeting and verify the next interaction changes without losing inventory or position. Introduce a compilation error and confirm the previous behavior survives. Test an active dialogue, unsupported changes and child exit.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
