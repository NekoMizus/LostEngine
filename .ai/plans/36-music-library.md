# Manage songs and jingles

Add a revision 289 music browser for user-provided local MIDI files. Help a designer distinguish background tracks from jingles and find where they are referenced.

Inspect `songs/`, `jingles/`, `pack/midi.pack` and `scripts/music/` in Content. Engine’s `tools/pack/media/Ondemand.ts` uses one ID namespace for both folders.

## Implementation

- List the category, symbol, ID, track count and duration where available. Link to script and area references. Highlight missing files, unassigned IDs and basename collisions.
- Import a chosen local `.mid` into the selected category. Validate its header, bounded track chunks and timing mode. Preserve the supplied bytes. Keep previews opt-in and stop them on selection change.
- Review a single new file and ID together through the worker. Keep previous IDs stable. Explain that registration alone does not add an area trigger.

## Acceptance checks

Use a synthetic silent MIDI fixture to verify both categories, reload and compilation. Reject truncated tracks, duplicate names across folders and stale pack changes. Verify no file survives a canceled review.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
