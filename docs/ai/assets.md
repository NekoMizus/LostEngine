# Assets and animation

`packages/formats/{model,animation,definitions}.ts`

```ts
decodeModel(data: Uint8Array): Model
decodeSet(bytes: Uint8Array): Frame[]
pose(parts: Model[], frame: Frame): Model[]
modelNames(d: Definition, shape: number, models: Set<string>): string[]
shapes(d: Definition, models: Set<string>): number[]
```

- OB2 `Model` → vertices, faces (a/b/c, colour, texture, alpha), axes, labels. `.anim` → `Frame {id,delay,steps}`. Pose copies vertices, applies labels across parts with shared pivot. Types 0 pivot, 1 translate, 2 rotate, 3 scale.
- Definition `model` / `modelN` fields resolve against available symbols. LOC suffix by shape, 11 → 10, 5–8 → 4. Prefer shape 10.

## `packages/renderer/assets.ts`

```ts
new Assets(project: Project)
ready: Promise<void>
sequence(d: Definition): Frame[]
geometry(d: Definition, shape?: number, frame?: Frame): Geometry | null
material(id?: number): THREE.MeshStandardMaterial
releaseGPU(): void
dispose(): void
```

- `definitions` LOC by ID. `floors` by ID + 1. `ready` loads PNGs, magenta → transparent. Missing/unsupported files → diagnostics.
- Texture sources are CPU-backed `ImageData`. On WebGL loss, `releaseGPU()` frees graphics resources and retains the decoded assets for reuse. The viewport and previews redraw on context restoration.
- `geometry` maps numbered `retexNs` and `retexNd` texture symbols through `textureIds` before selecting materials, including thatched roofs.
- `geometry` caches static mesh data and null results. Geometry = buffer geometry + materials. Frame geometry transient, disposed by `packages/ui/widgets.tsx` preview. Dispose Assets on project replacement.
- `packages/editors/animation.tsx` links `anim`, `readyanim`, comma-separated `walkanim` → `catalog.seq`. `sequence` resolves contiguous `frame1…` via `project.animationIds`. Skip missing frames. Delay = override or frame or 1, ×20 ms. Slider zero-based, counter one-based.
