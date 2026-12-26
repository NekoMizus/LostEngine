# Replace a group in a legacy cache copy

Add an advanced offline export tool for replacing one supported gzip group in a copied legacy 289 cache. Keep normal Browse cache access read-only.

Use `packages/cache/disk.ts` and `docs/ai/cache.md` for sector headers, index records and group compression. Limit the first version to non-JAG legacy groups with a known two-byte version trailer.

## Implementation

- Choose a group and a local uncompressed payload. Show original and proposed sizes and checksums. Validate compression limits, trailer policy and all sector references before writing.
- Copy the cache to a new directory. Append fresh sectors and update the copied index entry. Reopen through `DiskCache` and compare decoded bytes and all untouched groups. Remove incomplete staging files on failure.
- Explain that external version manifests may still require a full build. Keep JS5, encrypted groups and runnable client release generation outside this export.

## Acceptance checks

Use synthetic one-sector and multi-sector groups. Check larger and smaller replacements, broken chains, size limits and cancellation. Compare all original file bytes and confirm the input directory cannot be selected as output.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
