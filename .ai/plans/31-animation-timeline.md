# Edit animation keyframes

Extend animation playback into a timeline editor for a revision 289 animation set. Let an artist duplicate poses, adjust timing and author a short motion on an existing skeleton.

Study `packages/formats/animation.ts` and `packages/editors/animation.tsx`. The displayed frames include inferred pivot operations. Preserve the underlying skeleton, transform masks and delay data separately.

## Implementation

- Provide frame duplication, deletion, reordering and a scrubber. Highlight vertices affected by a label and edit supported translation, rotation and scale channels with immediate preview.
- Constrain edits to compatible labels and representable values. Detect unsupported transform types before enabling export. Encode a new set and decode it again to verify the pose and timing.
- Allocate fresh set, frame and sequence IDs. Review the `.anim`, corresponding pack entries and `.seq` source as one batch. Leave the source animation linked as before.

## Acceptance checks

Build a three-frame gesture and link it to a copied NPC. Compare preview and client playback, including a zero-delay fallback. Test multipart pivots, invalid deltas, ID conflicts and rollback.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
