# Expand JS5 cache inspection

Improve the read-only JS5 browser so a user can measure how much of a local cache the editor understands and inspect unsupported records.

Start with `packages/cache/definitions.ts`, `packages/cache/disk.ts` and `tests/cache.test.ts`. Existing support covers selected location and item fields in archives 16 and 19 using generated fixtures.

## Implementation

- Add a cancellable scan of selected archives with counts for decoded, unsupported and damaged records. Include archive, group, file, opcode and byte offset when known. Keep unsupported containers distinct from record errors.
- Extend the decoder only for layouts confirmed by a compatible format reference or trusted fixture. Display resolved fields and retain a bounded byte preview for failures. Never guess how many bytes an unknown opcode occupies.
- Keep existing CRC checks, decompression limits and read-only access. Avoid retaining every group in memory. Label the 500 profile separately from actual verification.

## Acceptance checks

Test mixed valid and invalid files in one group, malformed lengths, unknown opcodes and cancellation. Run against a user-provided cache when available and report its coverage separately from synthetic tests.

Follow [AGENTS.md](../../AGENTS.md) for implementation, tests and documentation.
