# Support a second full runtime

Generalize full compilation and Play behind revision-specific adapters. Target 291 as the second integration while keeping 289 and map-only profiles working.

Inspect `packages/revisions/index.ts`, `build.mjs` and `packages/packer/full.ts`. Source compatibility does not establish compiler, map store or client compatibility.

## Implementation

- Detect trusted build-time Engine and client inputs independently by revision. Report distinct compile and play capabilities with reasons in the desktop UI. Never execute code from an opened Content folder.
- Select the matching compiler, output verifier and launcher from the active profile. Key cached stages by canonical project, revision and adapter version. Keep 245.2 intact as a number.
- Use adapter fixtures to test missing and mismatched pieces. Leave 291 disabled until a matching trusted checkout and real compile, login and map verification are available. Report unavailable integration checks clearly.

## Acceptance checks

Run 289 with and without Engine. Verify 225 still packs independently. With compatible 291 fixtures, compare every map stream, inspect a known location in Play and switch back to 289 without reusing outputs.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
