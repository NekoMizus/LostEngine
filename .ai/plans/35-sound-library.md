# Manage sound effects

Add a Sounds tab for revision 289 `.synth` files. Support importing a compatible user-provided effect and assigning it to a known NPC sound parameter.

Read `pack/synth.pack`, `pack/synth.order` and Engine’s `tools/pack/media/Client.ts`. Preserve the distinction between a numeric ID and its packing order.

## Implementation

- Index symbols, IDs, source paths and references. Flag missing files, duplicate basenames and unregistered effects. Load bytes only on selection.
- Validate the effect structure against the client decoder with size and duration bounds. Keep unsupported formats read-only. Provide an audition control for supported sounds with explicit stop and volume.
- Review the new binary, ID, order entry and optional parameter change together. Use exclusive creation and roll back if any target changed. Keep existing order entries stable.

## Acceptance checks

Use a synthetic short effect for tests. Verify one registration, correct lookup after reload and an audible local trigger. Test truncated input, duplicate names and switching projects during playback.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
