# Offline 289 cache copy

`packages/cache/copy.ts` · `LegacyCopy` holds one worker-side review. Separate from the read-only [cache browser](cache.md). No project, compiler or runtime required.

```ts
const copy = new LegacyCopy(folder)
const review = await copy.preview(1, 2, payloadFile, signal)
const { destination, unchanged } = await copy.export(review.id, newFolder, signal)
```

- `source` lists `root` and `groups: {archive, id, size}[]`. Only `main_file_cache.dat` and present `.idx0`–`.idx4` files are copied. Reject JS5 and extended indexes. Archive 0 is only carried and compared. Select an existing archive 1–4 group.
- Review binds archive, group, payload name, original version and checked group count. `before` and `after` carry decoded `size`, `crc`, packed size `packed`, `gzipCrc` and `sectors`. CRC32 is unsigned. The gzip CRC excludes the two-byte version. Verify the gzip footer, including length and CRC, and preserve the nonzero big-endian trailer. Match Engine 289's gzip OS byte 0 and 2,000,000-byte packed limit. Max decoded 32 MiB.
- Before staging, validate every referenced sector, chain termination, empty index entry and 24-bit sector capacity. Compare SHA-256 snapshots of the inputs with the review. Require a new destination outside the source, with a canonical parent.
- Stream to a private sibling folder, check the copy, then append at `ceil(datSize / 520)`. Each new sector carries group u16, part u16, next u24 (last 0), archive + 1 u8 and 512 bytes of payload or padding. Only change the selected index entry at `6 * group` to length u24 and first sector u24.
- Reopen with `DiskCache`. Check every index, every chain, the exact packed and decoded replacement and every untouched raw group. Recheck inputs and destination before publication by rename. On success consume the review. On error or cancellation remove the staging directory.
- No game-level asset validation, encryption support, version list updates or runnable release. See [Local game](local-game.md) for a full export.
