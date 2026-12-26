# Edit sprite sheets

Add a sprite browser and pixel editor for revision 289 Content. Let a designer select one frame of an existing sheet, edit it and inspect every interface reference affected.

Use Engine’s `tools/pack/sprite/Images.ts` to determine supported media names, sheet dimensions, tile order and transparency. Treat special composites such as the split background as read-only initially.

## Implementation

- Index `sprites/` lazily and show frame IDs and actual pixel sizes. Resolve references such as `graphic=tradebacking,0` to the correct image.
- Offer pixel painting and same-size PNG frame replacement. Keep sheet dimensions and frame ordering fixed. Use the packed palette preview to warn about changes to neighboring frames.
- Review the changed frame and overall sheet. Save with a worker-side stale-byte check. Leave unrelated pixels untouched and refresh linked previews.

## Acceptance checks

Edit a middle frame in a synthetic sheet. Compare all other frames after reload and compilation. Test transparency, oversized input, an unknown layout, duplicate references and cancellation.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
