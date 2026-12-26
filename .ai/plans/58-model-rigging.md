# Assign model animation labels

Add a label editor for user-created OB2 models. Let an artist assign groups of vertices to an existing animation skeleton and inspect how each limb moves.

Extend the encoder from [model import](28-model-import.md). Read `packages/formats/model.ts` and `packages/formats/animation.ts`. A vertex stores one byte-sized label. A transform can affect several labels.

## Implementation

- Choose a compatible animation set. List its transform groups, pivots and label IDs. Color vertices by assignment, allow box selection and show unassigned vertices distinctly from label zero.
- Support assign, clear, hide, isolate and undo. Preview selected frames through `pose` using the draft labels, including multipart pivots. Explain unused groups and missing labels.
- Export a named model copy with its label stream. Validate representable IDs and preserve supported mesh data. Keep incompatible models read-only. Leave skeleton creation and weighted skinning outside this feature.

## Acceptance checks

Use a two-part fixture to move one limb around a shared pivot. Verify untouched vertices, save and reload the assignments and compare the same poses. Test invalid labels and a canceled copy.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
