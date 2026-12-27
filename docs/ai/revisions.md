# Revision profiles

`packages/revisions/index.ts` · `detect.ts`

```ts
interface RevisionProfile {
  revision: number
  cache: 'legacy' | 'JS5'
  source?: string
  maps?: MapCodec
}
detect(root: string, override?: number): number
mapCodec(revision: number): MapCodec
```

| Export | Scope |
| --- | --- |
| `sourceProfiles` | 225, 244, 245.2, 254, 274, 289, 291. JM2 parse + encode. |
| `legacy` | 289. Base source profile. Only revision with full compile/play. |
| `js5` | 500. Cache only. No source codec. |

## Detection order

1. Explicit override, reject unsupported number. Preserve fractional 245.2.
2. Last component of `.git/HEAD` if recognized.
3. LF-normalized `pack/model.pack` CRC32 in `known`.
4. `pack/map.pack` present → 289, absent → 225.

Numeric `open` sets session override. Reload retains revision. New folder selection detects again. For a [copy](projects.md) whose model list would detect differently without Git, the worker stores a revision hint in `userData/profile-<sha256 of root>.json`. Apply only for the same model list without `.git`. [Cache](cache.md) profile chosen independently by data filename.

For new squares, `mapCodec(rev).maxSquare` is 255 on both axes. Revision 289 client indexing covers X 0–99 and Z 0–254.

`mapCodec(rev).parse(source,ids?)` → [Square](maps.md). `encode(square)` → [streams](packing.md). Reject unsupported revisions. 225 omits client gzip maps and preload archive. 244+ requires terrain/scenery IDs in `map.pack`.
