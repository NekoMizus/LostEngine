# Cache API

Read-only. `packages/cache/disk.ts` · `DiskCache implements CacheProvider`. Renderer uses [Desktop](desktop-api.md).

```ts
new DiskCache(dir: string)
info: { root: string; revision: number; archives: number[] }
groups(archive: number): CacheGroup[]
inspect(archive: number, id: number): CacheFile[]
type CacheGroup = { id: number; size: number }
type CacheFile = {
  id: number; size: number; crc: number; preview: string
  error?: string; definition?: Definition
}
```

- `main_file_cache.dat2` present → JS5 500 profile, else `.dat` legacy 289. Archives from `main_file_cache.idxN`, N <255. Index record 6 bytes, data sector 520 bytes (8 header + 512 payload). No extended group IDs.
- Legacy archive 0 → JAG entries keyed by hash. Others → gzip excluding trailing 2 bytes.
- JS5 → reference table `raw(255, archive)` needs `.idx255`. Verify group CRC, unpack, split. Archive 16 loc, 19 obj, definition ID = group × 256 + file ID. `definitions.ts` decodes subset, unsupported opcodes → file.error. Invalid group/container → throw.
- File preview first 32 bytes hex. No encrypted group support. JS5 tested with generated fixtures only.

## `packages/cache/container.ts`

```ts
jagFiles(raw: Buffer): { hash: number; data: Buffer }[]
unpackJs5(bytes: Buffer): Buffer
readIndex(data: Buffer): Map<number, { crc: number; version: number; files: number[] }>
splitGroup(data: Buffer, files: number[]): Buffer[]
```

JS5 type 0 raw, 1 bzip2, 2 gzip. 32 MiB payload cap. Index protocols 5/6, named flag 0/1. Signed chunk length deltas. Tests in `tests/cache.test.ts`.
