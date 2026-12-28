# Asset library and revision imports

See the [viewer and import workflow](../humans/asset-import.md). The renderer uses `window.studio` via [Desktop](desktop-api.md). Types are in `packages/core/import/api.ts`. `AssetLibrary` owns one worker session and a local SQLite dictionary. Keep filesystem choices in the main process and payloads in the worker.

## Session protocol

1. Subscribe to `onLibrary` and dispose on exit. `pickLibrary(source, mode)` returns `LibraryInfo | null`. Sources are `project` (browse only), `cache` (current disk cache), `folder` and `zip`. Modes are `browse` and `import`. An import binds to the active workspace.
2. Before scanning, optionally call `pickKeys(id)` for OpenRS2 JSON or `installNames(id, 'file' | 'folder', profile)`. Call `scanLibrary(id, profile)` with a numeric Content revision, 289 for legacy, or a [JS5 profile](cache.md). Verified profiles are fixed. A ZIP uses its private extracted snapshot.
3. `libraryPage(id, filter, offset)` returns at most 100 rows, counts and a selection summary. Start with `{ query: '' }`. Optional filters are `kind`, `status`, `confidence`, `selected` and `issues`. `#ID` and numeric cache paths match whole IDs. `assetDetail(id, key, target?, subject?)` supplies previews, aliases, dependency edges, candidates and field changes. Keys such as `model:138` are local to one catalog. Search more targets with `libraryTargets(id, key, query)`.
4. `chooseAssets(id, change)` accepts `{key, choice?}` or `{filter, action}`. Individual actions are `add`, `reuse`, `update` and `skip`. Omit the choice to clear it. Reuse and update need a target key. Bulk actions `add`, `update` and `clear` span all filtered pages. Skips, manual-only fields and ambiguous matches stay out of bulk selection. `{action:'deselectBlocked'}` drops affected add and update choices, including dependent parents.
5. `reviewAssets(id)` prepares and validates a private batch. Use **the returned review ID** for `reviewFiles(reviewId, offset, query?)` (20 files, optional case-insensitive path substring) and `applyAssets(reviewId)`. Choices and alias changes invalidate the review. Apply consumes the token, checks source and project snapshots and calls the shared save journal. Reload the project on success. Use `cancelLibrary()` for work in progress and `closeLibrary(id)` on dismissal.

## Conversion and matching

- `packages/cache/input.ts` stages bounded disk-cache ZIP members with checksum checks. Configuration fingerprints identify known 468, 681 and OS 217 layouts. `keys.ts` scopes supplied keys to groups. A missing scenery key leaves independently readable terrain available.
- `packages/formats/import/` contains strict codecs. `packages/core/import/{content,legacy,js5}.ts` populate a `Catalog` of assets and references. Animation sets normalize frame IDs. Revision 225 splits bases and frames. JS5 floors use `flo:uN` and `flo:oN` before mapping to Content. Cache-only metadata can appear in Properties.
- `Comparison` matches normalized data, geometry and identity evidence. `Selection` starts empty, traverses required links, reserves IDs and checks the shared media index budget and target-specific fields. Conflicting geometry requires a decision. Definition updates patch checked keys only. Map comparisons use destination IDs. For duplicate cache scenery, only a single equivalent type already used on that square can inform the preview. Cache weights compare in whole grams. Isolated scenery stems may need extra shape copies. A rescan associates those generated copies with a unique, byte-identical original. Cache definitions and static interfaces compare visual dependencies by equivalent content after remapping. This comparison never binds an unresolved duplicate for writing.
- `prepare.ts` checks the batch size, revalidates generated files and packs changed squares. Matching local compilers enable a private full build. `backups.ts` journals original bytes and expected hashes before publication and rolls back failed writes. The session rejects stale inputs and other workspaces.

## Dictionary inputs

`build.mjs` copies the normalized tables from `packages/cache/names/` to `dist/names/`. `asset-names.sqlite` lives under Electron user data. Bundled data, local dictionaries and manual names have distinct sources. `identifyAsset(id, key, name)` stores an alias scoped by profile, kind, ID and available fingerprint. An empty name clears it.

- Load Content for model fingerprints and pack symbols, or a single `<kind>.pack` for IDs in the selected profile. Supported RuneLite gameval classes are listed in `dictionary.ts` and suggest Old School names.
- Use UTF-8 TSV with columns `profile`, `kind`, `id`, `name`. For example, `468`, `model`, `138`, `example_model` separated by tabs. Blank lines and lines starting with `#` are ignored. The loader also accepts RuneStar archive/group/file/hash/name rows and two-column hash/name rows.
- A colliding name lookup becomes a suggestion. The bundled historical model table contains IDs, names and SHA-256 fingerprints only. See the repository's `THIRD_PARTY_NOTICES.txt` for sources and licenses.

Run `npm test -- tests/import.test.ts tests/import-sources.test.ts` and the [desktop tests](testing.md) in `tests/library.spec.ts`. The real ZIP cases use optional local 468 fixtures.
