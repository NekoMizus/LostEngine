# Create a new map square

Add a Create square action to the Map browser. Accept square coordinates, show the world bounds and let the user choose flat grass or blocked ocean before writing anything.

Read `packages/core/project.ts`, `packages/packer/build.ts` and `docs/ai/content-formats.md`. Existing saves require known files. The new workflow needs guarded creation.

## Implementation

- Validate coordinates against the active codec and check both the map list and disk for collisions. Resolve floor IDs by symbol. Disable presets with missing dependencies.
- Generate a valid 64×64 JM2 square with explicit heights and empty placement sections. Use the ocean format accepted by `checkOcean`. Preview borders against available neighbors.
- Allocate unused terrain and scenery IDs in `pack/map.pack` for 244 and later. Preserve existing IDs and skip this step for 225. Allow an optional label.
- Review the complete batch. In the worker, recheck all files, create exclusively and roll back only this operation’s changes on failure. Reload and focus the square.

## Acceptance checks

On disposable projects, create and pack land and ocean. Verify island generation accepts the ocean. Test duplicate coordinates, a stale pack, cancellation and rollback after a partial write.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
