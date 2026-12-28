# Cache API

Read-only. `packages/cache/disk.ts` · `DiskCache implements CacheProvider`. Renderer uses [Desktop](desktop-api.md). [Asset imports](asset-import.md) read the same disk layout and write to Content. Offline 289 exports use the separate [cache copy](cache-copy.md) API.

```ts
new DiskCache(dir: string)
info: { root: string; revision: number; archives: number[] }
groups(archive: number): CacheGroup[]
inspect(archive: number, id: number, profile?: Js5Profile): CacheFile[]
type Js5Profile = '500' | '468' | '681' | 'os217'
type CacheGroup = { id: number; size: number }
type CacheFile = {
  id: number; size: number; crc: number; preview: string
  definition?: Definition; partial?: Definition
  status?: 'unsupported' | 'damaged'; error?: string
  opcode?: number; offset?: number; previewOffset?: number
}
```

- `main_file_cache.dat2` → JS5, default profile 500. `info.revision` identifies the default reader only. Otherwise `.dat` → legacy 289. Numbered `main_file_cache.idxN`, N <255. Index entries 6 bytes, sectors 520 bytes (8 header + 512 payload, or 10 header + 510 payload for JS5 group IDs above 65535).
- Legacy archive 0 → JAG entries keyed by hash. Others → gzip excluding trailing 2 bytes.
- JS5 needs `.idx255`. Read the reference table at (255, archive), verify group length and CRC before unpacking and splitting. Invalid group → throw. Unknown opcode → stop that file. Keep completed fields in `partial`. Preview up to 32 bytes in hex, starting at `previewOffset ?? 0`. Record offsets are zero-based within the unpacked file.

## Coverage

`packages/cache/scan.ts` · `await scanCache(cache, [16, 19], '500', signal, progress)` returns `{cancelled, archives}`. One row per visited archive. Main forwards cancellation to the worker. Yield between groups and inside long file lists. Retain one index pair and one unpacked group at a time.

- `groups / total` counts visited disk groups, including failed groups. `decoded`, `unsupported` and `damaged` count files. Unknown layouts count as unsupported. An early terminator followed by more bytes counts as damaged.
- `unsupportedContainers` and `damagedContainers` count index or group failures separately. The latter includes unreadable or possibly encrypted payloads. No decryption. No file counts inferred from failed groups.
- `issues` samples up to 32 per category per archive, favoring distinct opcodes after the first eight. A group failure omits file, an index failure also omits group. Inspect another file by ID for more examples.

## Definition profiles

`packages/cache/definitions.ts` uses LostCity Client `d19982a` (500) archive initialization and `src/config/*Type.ts` field layouts. Other profiles follow the compatible subsets in the local importer and samples. Numeric IDs and packed values stay numeric. Unknown field semantics retain opcode labels.

- All profiles use archive 2 for underlay (1), kit (3), overlay (4), inventory (5) and varp (16). File ID is definition ID. Profile 500 also reads parameters (11) and structs (26).
- 500 and 681 use group × stride + file ID. Archives 16 scenery, 19 item and 21 spot effect use stride 256. Archives 18 NPC and 20 sequence use 128. Archive 22 varbit uses 1024. Only 500 uses 17 enum with stride 256.
- 468 and OS 217 use archive 2 groups 6, 9, 10, 12, 13 and 14 for scenery, NPC, item, sequence, spot effect and varbit. No split-archive fallback. OS 217 item weights and slots and 681 wide model IDs are profile-specific.

## Sample runs

Generated tests exercise the 500 layouts, including mixed files in one group. No real revision 500 cache was available. Separate read-only scans used the following supplied OpenRS2 samples, each with its matching profile and all on-disk archives selected. Results describe these snapshots only.

| Sample | Groups visited | Decoded files | Unsupported files | Damaged files | Unreadable groups |
| --- | ---: | ---: | ---: | ---: | ---: |
| 468 #633 | 39,782 | 56,188 | 154,994 | 0 | 781 |
| 681/682 #280 | 113,490 | 33,749 | 729,505 | 0 | 2,221 |
| OS 217 #1551 | 87,959 | 86,905 | 319,364 | 0 | 2,269 |

Unreadable groups were in archive 5. No unsupported containers. Unsupported files include non-definition archives. All 14,674 records in 681/682 archive 18 hit unsupported layouts.

## Container functions

`packages/cache/container.ts` supports JS5 type 0 raw, 1 bzip2, 2 gzip. 32 MiB payload cap. Index protocols 5–7, flags 0–15, signed chunk length deltas. Tests in `tests/cache.test.ts`.

```ts
jagFiles(raw: Buffer): { hash: number; data: Buffer }[]
unpackJs5(bytes: Buffer): Buffer
readIndex(data: Buffer): Map<number, { crc: number; version: number; files: number[]; name?: number; names?: number[] }>
splitGroup(data: Buffer, files: number[]): Buffer[]
```
