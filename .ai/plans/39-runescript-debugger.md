# Debug RuneScript execution

Add an opt-in local 289 debugging session for tracing an NPC interaction from the source editor. Start with breakpoints, continue, step and read-only locals.

Inspect the local Engine’s `ScriptRunner.ts`, `ScriptState.ts` and `ScriptFile.ts` under `src/engine/script/`. Bind source locations using compiled program counters and line tables.

## Implementation

- Instrument only the debug runtime through `runtime.mjs`. Resolve breakpoints against the running build and flag missing line mappings or changed source. Leave the trusted Engine checkout unchanged.
- Use a dedicated control channel that remains responsive while paused. Stop at a safe instruction boundary, preserve interpreter state and freeze simulation time consistently. Auto-resume or stop on debugger disconnect.
- Highlight the current line, call frames and bounded typed values. Restrict evaluation to inspection. Handle client timeouts explicitly and keep ordinary Play free of debug hooks.

## Acceptance checks

Break in a small handler, step into a procedure and continue exactly once. Test loops, a missing mapping, disconnect while paused and relaunch. Verify no repeated rewards or orphaned processes.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
