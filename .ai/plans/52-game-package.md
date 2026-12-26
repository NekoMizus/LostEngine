# Export a playable local build

Add Export local game for a successful revision 289 build. Produce a directory that can start the compiled world on a compatible machine without opening the Content project or the editor.

Read `packages/packer/full.ts`, `runtime.mjs` and `apps/desktop/play.mjs`. Existing stages include source copies and the play launcher depends on a local Engine path.

## Implementation

- Create a reviewed export list containing required packed data, runtime, launch code, dependencies and applicable notices. Exclude source checkouts, player saves, logs, secrets and editor settings.
- Declare the supported platform and runtime prerequisites in a versioned manifest. Require operator-provided client files and matching key material separately. Check prerequisites before starting and bind the local world to loopback.
- Stage in a new directory, verify file sizes and checksums, and include launch, stop and save-location instructions. Keep public distribution and hosting separate.

## Acceptance checks

Export a disposable world and launch it from a clean folder with the prerequisites supplied. Verify login, a known edit, restart and shutdown. Test missing prerequisites, a corrupted file and an occupied destination.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
