# Check supported versions

A revision is a version of the game data. Check the number beside **World** before you start. If you're following the first tutorial, use **289**.

## Editable Content

| Revision | What works |
| --- | --- |
| 289 | Edit maps, [art and audio](art.md) and sources, pack maps, compile and play locally with the optional Engine setup |
| 225, 244, 245.2, 254, 274 and 291 | Edit and pack JM2 maps. Create and edit RuneScript files. Full compilation and client playtests cover 289 only. |

The original 289 example has 534 map squares. Historical checks compare terrain and scenery. Full compilation compares all four streams per square, or 2,136 streams for that example. Other listed revisions have been checked against available historical map checksums and model files.

### If the number looks wrong

LostEngine checks the project's Git branch, then the list of model IDs. For an unfamiliar project, it assumes 289 when `pack/map.pack` exists and 225 otherwise. If copying a customized template removes the only clue to its revision, LostEngine remembers that revision locally until the model ID list changes or the copy gets its own Git checkout.

If you know the correct revision, save your changes, then choose it from the menu beside **World**. This reloads the same files with that reading profile for the session. It does not convert your project to another version.

## Read-only caches

- **Legacy** (`.dat`). Browse JAG archives and compressed groups. Tested with a local 289 build.
- **JS5** (`.dat2`). Browse groups using index versions 5 or 6 and inspect selected revision 500 scenery and item fields. Tests use generated examples. A real revision 500 cache remains unverified.

Follow the [cache browser guide](cache-browser.md) to open a cache.
