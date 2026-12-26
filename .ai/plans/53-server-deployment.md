# Prepare a server release

Build a deployment preparation workflow for an operator-managed 289 server. Let a maintainer stage, verify and roll back a game data release before configuring any external hosting.

Start from `docs/ai/packing.md` and the verified `data/pack` output. The editor’s Play lifecycle is temporary. Keep release directories separate from editor builds and player data.

## Implementation

- Choose a compatible runtime installation and local releases directory. Generate a release manifest with revision, build identity, required files, sizes and checksums. Show a dry-run comparison with the active release.
- Check runtime compatibility, free space and separately supplied configuration. Copy to a new immutable release directory. Never package private keys, personal credentials or saves.
- Run an isolated loopback readiness test with disposable data. Support explicit activation while the managed service is stopped and a reversible switch to the last verified release. Leave external network configuration to the operator.

## Acceptance checks

Stage two releases, switch between them and verify player data stays separate. Reject a corrupted manifest, mismatched runtime, running service or failed readiness check without changing the active release.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
