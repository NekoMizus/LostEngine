# Art editing in revision 289

`packages/core/art.ts` defines `ArtProvider`, `ArtDraft` and `ArtReview`. `ContentProvider` extends `ArtProvider`. Use [desktop IPC](desktop-api.md). The worker serializes requests and owns the active workspace, binary reads and writes.

## Review a binary change

```ts
pickAsset(kind: 'obj' | 'png' | 'synth' | 'midi'): Promise<Picked | null>
previewArt(draft: ArtDraft): Promise<ArtReview>
saveArt(reviewId: string): Promise<string>
```

- Main opens a native single-file chooser. Cancel returns null. Only main supplies the path to the worker. Results contain a basename and OBJ text, PNG pixels or validated audio bytes with metadata. Regular files only, at most 1 MiB. No renderer paths for imports or destinations.
- Preview in `packages/core/create-art.ts` derives paths, reads dependencies, validates bytes and prepares pack edits. Display `file`, `size`, `previous`, `details`, `patches` and optional `palette`. New symbols match `^[a-z][a-z0-9_]{0,39}$` excluding device names. Append IDs after the highest current ID. Reject basename collisions case-insensitively.
- Send only the latest workspace review ID to `saveArt`. The worker consumes it, rebuilds and compares the batch, then publishes guarded writes and updates the source index. New assets use exclusive links from staged files. PNG replacements compare existing bytes. Rollback checks identity and contents before removing or reverting binaries. Return value is the project-relative asset path. Reload on success. On conflict inspect disk changes and request a new review.
- Never send these patches through ordinary `save`. A later definition link, inventory icon edit or layout change uses [source review](workspace.md#update-existing-files) separately. The map must be clean before opening an art tool.

The renderer can start a model review using `objDefaults` from `packages/formats/mesh.ts`.

```ts
const picked = await window.studio.pickAsset('obj')
if (picked?.kind === 'obj') {
  const review = await window.studio.previewArt({
    kind: 'import', symbol: 'practice_peak', text: picked.text, options: objDefaults,
  })
  // Expect models/practice_peak.ob2 and one model.pack append in the review.
}
```

## Static models

- `parseObj(text, options?)` handles triangles, positive and relative indices, validates optional UV and normal references, ignores materials, and reports 1-based error lines. Options include `up` (Y or Z), `scale` (default 128 units per tile), `ground`, `reverse` and `colour` (16-bit HSL). Integer mesh vertices use Y up. Convert Y-up OBJ as `[x,y,-z]`, Z-up as `[x,z,y]`. The encoder negates Y for OB2.
- `editableMesh(bytes)` checks raw flags before [decoding](assets.md). Exclude texture axes, face flags, per-face priority, alpha and face/vertex labels. Compare re-encoded geometry. `editMesh(mesh, selection, edit)` returns a new validated mesh. Selection uses a zero-based vertex or face. Snap the translation delta to an integer interval. Color edits require a face.
- `encodeMesh(mesh)` uses signed smart deltas (−16384…16383), explicit triangle order 1, unsigned 16-bit section lengths, max 4,096 vertices and faces. Reject invalid indices and collapsed faces. Draft `{kind:'mesh', symbol, from, mesh}` must keep topology and priority. Create `models/<symbol>.ob2` and append `pack/model.pack`. Reject names that would extend an existing scenery model family.
- `source(file, line, {kind:'model'|'seq', symbol})` in the store starts a definition copy with the model or NPC ready animation prefilled. Use a single-model scenery definition or an NPC compatible with the sequence.

## Vertex labels

- `rigMesh(data)` in `packages/formats/mesh.ts` returns `{mesh,model}`. Accept the static subset plus an optional vertex-label stream. `editableMesh` still rejects labeled input. `encodeMesh(mesh, undefined, labels)` writes one unsigned byte per vertex after the triangle orders and sets the trailer flag. Validate integers before casting. Reject holes, nulls, length mismatches and values outside 0–255.
- `rigSet(bytes)` in `packages/formats/rig.ts` accepts registered sets with transform types 0–3 and at least one active movement group with labels. `rigParts(model, from, names, read)` appends distinct labeled companions. Limit the combined preview to 4,096 vertices and faces each. `rigCoverage` counts assignments on the first model, missing IDs across all parts and groups used by any frame, including inferred pivots.
- `pose(parts, playback(set.skeleton, frame), labels)` previews the draft on the first part. A null skips all transforms and pivot sums. Zero participates normally. Hidden points still affect the pose. Multipart `bindVertices` visits each part’s faces and then texture axes. It merges coincident positions using the first label and omits loose points from the pivot. For example, draft `[0, 1, null]` and a translation of label 0 move just vertex 0 on the edited part.
- Review `{kind:'rig', symbol, from, set, parts, labels}` with model symbols in `parts` excluding `from`. Require a complete assignment and at least one label on the edited model in this skeleton. Labels outside the set remain stationary. Recheck all model and set files and registrations, derive the mesh from disk-checked project data, decode and compare the copy. Only create `models/<symbol>.ob2` and append `pack/model.pack`. OB2 stores neither the set nor companion names.

## Animation sets

- `readSet` in `packages/formats/animation.ts` retains skeleton types and label lists, per-frame masks, channel values and raw delays. `playback` infers missing pivots for display. Only encode explicit masks. `encodeSet` checks lengths, IDs, masks, signed smart values, and decoded poses and delays. `pose` shares pivots across parts and uses client fixed-point angles. The timeline can highlight all labels in the selected group or one label. This only changes the preview.
- `timeline(seq, project.animations, project.animationIds)` in `timeline.ts` resolves consecutive `frameN` fields from one set. No secondary frames. Transform types 0–3 only. `moveKey` duplicates, deletes or reorders poses. `keyframe(set, key, labels)` applies unique edits to translation, rotation or scale channels whose group intersects the preview actor's labels. Packed Y points down, 256 rotation units per turn, scale 128 is identity.
- Draft `{kind:'motion', symbol, sequence, target:{kind,symbol}, keys}` has 1–255 poses. Each key names a source frame ID, byte delay, override 0–32767 and changes. Delay is override or raw delay or 1. Timeline ticks are 20 ms, with one additional tick for non-scenery actors.
- Create `models/<symbol>.anim`, append `animset.pack`, `anim.pack`, `seq.pack` and create `scripts/general/configs/motion_<symbol>.seq`. Check embedded frame IDs for conflicts. Verify the source sequence, frame, set, actor and model IDs against disk. Output includes ordered frame names and nonzero overrides. Existing definitions and sequences stay linked.

## Source-backed previews

- `inventoryIcon(models, fields)` in `packages/renderer/icon.ts` uses resolved item values, resize, ordered recolors, fixed-point perspective and scanline shading at 32 × 32. Returns pixels, clipping and empty flags. Client brightness, textures, transparency, priority order and certificate or stack overlays can differ. `frameItem` writes only the six framing keys requested. Angles 0–2047, zoom 0–65535, signed offsets also accept unsigned encodings.
- `interfaceLayout(text,file)` in `packages/formats/interface.ts` resolves the root (default 512 × 334), source-ordered children, local and absolute bounds, ancestor clips and warnings. `layoutAt` picks the last visible hit. Show hidden layers only along the current selection path. A link to an `activegraphic` line previews that variant. `componentAtLine` resolves the source section even for interleaved children. `inv` and `invtext` keep local slot counts, with pixel bounds calculated using 32 × 32 or 115 × 12 slots plus margins. `dragBounds` snaps movement or resize. `layoutEdit` updates only changed `x/y` (signed 16-bit) and `width/height` (1–65535) via `record` and `setField`. For `shop_template.if` moving `com_0` right four pixels changes just its X from 12 to 16. Keep `interface.pack` and `interface.order` untouched.

See [media editing](media.md) for sheets, palettes, sound and MIDI.
