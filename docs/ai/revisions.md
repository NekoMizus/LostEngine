# Revision profiles

`packages/revisions/index.ts` · `detect.ts`

```ts
interface RevisionProfile {
  revision: number
  cache: 'legacy' | 'JS5'
  source?: string
  maps?: MapCodec
  runtime?: RuntimeAdapter
}
detect(root: string, override?: number): number
mapCodec(revision: number): MapCodec
runtimeAdapter(revision: number): RuntimeAdapter | undefined
```

| Export | Scope |
| --- | --- |
| `sourceProfiles` | 225, 244, 245.2, 254, 274, 289, 291. JM2 parse + encode. |
| `legacy` | 289. Base source profile. |
| `js5` | 500 is the default [JS5 inspection profile](cache.md), independent of detected source revision. No source codec. |

## Runtime adapters

- `sourceProfiles` assigns a versioned adapter only to 289 and 291. Both verify `blob-v1`. Compiler, launcher and support files live in `dist/` for 289 and `dist/291/` for 291. Never derive executable paths from Content.
- `build.mjs` checks [trusted inputs](commands.md#environment) separately. Engine revision comes from the default in `WorldConfig.ts`. The login packet identifies the client. Check the client and matching key, record the client digest and recheck at launch.
- For 291, `packages/packer/runtime.ts` pins the compiler and runtime sources, configuration, word encoding and client files to Engine-TS `4da090d`. Revalidate [every stream and live login](testing.md) before changing these digests. Content `53addb8` has 542 squares.
- `capabilities(dist, revision)` checks the built `integration.json`, adapter version, compiler digest, client and runtime. Project and template summaries expose `canCompile`, `canPlay` and optional `compileReason`, `playReason`. A client issue leaves compilation available.

## Detection order

1. Explicit override, reject unsupported number. Preserve fractional 245.2.
2. Last component of `.git/HEAD` if recognized.
3. LF-normalized `pack/model.pack` CRC32 in `known`.
4. `pack/map.pack` present → 289, absent → 225.

Numeric `open` sets session override. Reload retains revision. New folder selection detects again. For a [copy](projects.md) whose model list would detect differently without Git, the worker stores a revision hint in `userData/profile-<sha256 of root>.json`. Apply only for the same model list without `.git`. [Cache](cache.md) profile chosen independently by data filename.

For new squares, `mapCodec(rev).maxSquare` is 255 on both axes. Revision 289 client indexing covers X 0–99 and Z 0–254.

`mapCodec(rev).parse(source,ids?)` → [Square](maps.md). `encode(square)` → [streams](packing.md). Reject unsupported revisions. 225 omits client gzip maps and preload archive. 244+ requires terrain/scenery IDs in `map.pack`.
