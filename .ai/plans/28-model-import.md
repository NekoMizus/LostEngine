# Import a static 3D model

Add Import model for a user-provided Wavefront OBJ. Produce a static, untextured OB2 model that can be linked to a scenery definition and viewed in revision 289.

Read `packages/formats/model.ts` and `docs/ai/assets.md`. The existing decoder projects packed data into display coordinates. Write a separate encoder for the supported subset.

## Implementation

- Parse positions and triangular faces, including relative indices. Reject bad references, degenerate triangles and unsupported geometry with line numbers. Ignore external material paths and offer a single face color.
- Preview axis conversion, winding, origin and scale against a tile. Quantize to legacy units. Check signed deltas, face indices, section lengths and the 1 MiB asset limit before writing.
- Use a desktop file picker and a guarded worker batch to create `models/<symbol>.ob2` and append one unique `pack/model.pack` ID. Reopen the catalog after success.

## Acceptance checks

Round-trip a synthetic pyramid through the encoder and decoder. Compare vertices and face winding. Place it through a scenery copy and compile. Test malformed input, overflow, stale registration and rollback.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
