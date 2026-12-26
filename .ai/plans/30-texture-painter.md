# Paint and replace textures

Build a texture editor for registered revision 289 PNGs. Allow pixel edits and importing a same-size replacement for an existing texture.

Read `packages/renderer/assets.ts` and Engine’s `tools/pack/sprite/Images.ts`. Match the editor’s magenta transparency handling and the packer’s palette behavior.

## Implementation

- Show a nearest-neighbor canvas, grid, eyedropper, pencil, fill, transparent swatch and undo by stroke. Offer a tiled preview and a linked model or floor preview.
- Decode through a bounded worker path using the existing image library. Reject malformed files and mismatched dimensions. Show palette reduction before accepting a lossy change.
- Review before and after pixels, dimensions and affected symbol. Compare disk bytes before replacing the file and refresh dependent materials after saving. Keep the ID stable.

## Acceptance checks

Paint a transparent edge and verify it after reopening, compilation and graphics context recovery. Test cancel, a stale file, oversized input and a palette near the packer limit.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
