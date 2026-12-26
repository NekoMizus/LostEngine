# Edit model geometry

Add Edit mesh to the model inspector for static OB2 assets. Let a builder reshape a simple object and save it under a new symbol without changing its existing uses.

Reuse the supported encoder and registration path from [model import](28-model-import.md). Inspect the raw OB2 flags before editing because `decodeModel` omits some original attributes.

## Implementation

- Start with untextured static meshes that round-trip through the encoder. Keep unsupported meshes viewable and identify the incompatible attributes.
- Offer orbit, vertex and face selection, axis-constrained translation, integer snapping and face color editing. Show tile scale, selection coordinates and local undo.
- Preview quantized output. Reject collapsed triangles or values outside encoder limits. Save a separate asset and offer a link to the definition editor. Do not relink existing placements automatically.

## Acceptance checks

Raise the peak of a test pyramid, recolor two faces and undo one action. Reopen the saved copy and compare geometry and colors. Check the original bytes, unsupported flags, cancellation and a full build.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
