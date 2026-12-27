# Assets and animation

`packages/formats/{model,animation,definitions}.ts`

```ts
decodeModel(data: Uint8Array): Model
decodeSet(bytes: Uint8Array): Frame[]
pose(parts: Model[], frame: Frame, draft?: (number | null)[],
     onPivot?: (group: number, packed: number[]) => void): Model[]
modelNames(d: Definition, shape: number, models: Set<string>): string[]
shapes(d: Definition, models: Set<string>): number[]
```

- OB2 `Model` → vertices, faces (a/b/c, colour, texture, alpha, flat shading), axes, labels. `.anim` → `Frame {id,delay,steps}`. Pose copies vertices and applies labels across parts with a shared pivot. For multipart geometry, coincident points take the first label in part and face order. Optional draft labels override the first part. Null excludes a vertex even from label 0. Playback steps include the group index. `onPivot` receives a snapshot in packed units after each explicit or inferred pivot. Types 0 pivot, 1 translate, 2 rotate, 3 scale. For raw animation masks, model export and source-backed previews see [art editing](art.md).
- Definition `model` / `modelN` fields resolve against available symbols. LOC suffix by shape, 11 → 10, 5–8 → 4. Prefer shape 10.

## `packages/renderer/assets.ts`

```ts
new Assets(project: Project)
ready: Promise<void>
sequence(d: Definition): Frame[]
geometry(d: Definition, shape?: number, frame?: Frame, transient?: boolean): Geometry | null
material(id?: number): THREE.MeshStandardMaterial
releaseGPU(): void
dispose(): void
```

- `definitions` LOC by ID. `floors` by ID + 1. `ready` loads PNGs, magenta → transparent. Missing/unsupported files → diagnostics.
- Texture sources are CPU-backed `ImageData`. On WebGL loss, `releaseGPU()` frees graphics resources and retains the decoded assets for reuse. The viewport and previews redraw on context restoration.
- `geometry` maps numbered `retexNs` and `retexNd` texture symbols through `textureIds` before selecting materials, including thatched roofs.
- `geometry` caches static mesh data and null results. Geometry = buffer geometry + materials. Frames and `transient: true` previews bypass the static cache. The preview disposes their geometry after drawing and keeps shared materials. Revision 289 NPC and item recolor pairs use direct values if both are below 100, otherwise RGB15 conversion. Apply item pairs in numeric order to the previous result. Dispose Assets on project replacement.
- `packages/editors/animation.tsx` links `anim`, `readyanim`, comma-separated `walkanim` → `catalog.seq`. Pass `sequences?: string[]` to `AnimationPreview` to supply ordered combat links instead. The first symbol follows the focused combat field. `sequence` resolves contiguous `frame1…` via `project.animationIds`. Skip missing frames and omit sequences without playable frames. Fall back to the first playable link when selection disappears. Delay = override or frame or 1, ×20 ms. Slider zero-based, counter one-based.

## Spell preview

- `spellFlight(from, to, projectile?, npc?)` uses tile points `{x,z}` and the seven [projectile numbers](definitions.md#combat-spell-effects-289). Impact cycle = delay + base + max(abs(dx), abs(dz)) × step. Wind Strike at four tiles gives 51 − 5 + 40 = 86 cycles. With no projectile, use zero for players and 64 for NPCs. A missing spell component identifies the standard NPC rows.
- `spellScene` in `packages/renderer/spell.ts` uses 128 units per tile, 20 ms per cycle, the start offset along the horizontal vector and a parabolic arc through the destination. Advance on both launch and impact cycles. Loop projectile frames with delay + 1. Warn on negative flight, coincident endpoints, vertical launch, invalid timing or missing assets.
- Use the existing preview renderer with posed meshes. Release transient frame geometry on replacement and dispose the scene on exit. The preview omits animated face alpha, NPC overrides and sound playback. Origin and splash heights are 92 units. The splash effect is `failedspell_impact`.
