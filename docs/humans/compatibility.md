# Check supported versions

A revision is a version of the game data. Check the number beside **World** before you start. If you're following the first tutorial, use **289**.

## Editable Content

| Revision | What works |
| --- | --- |
| 289 | Edit maps, [art and audio](art.md) and sources, pack maps, compile and play locally with the optional Engine setup |
| 291 | Edit and pack maps, edit sources, compile and play with the [verified 291 setup](building-and-playing.md#when-compile-or-play-is-unavailable). The Art and Gameplay designers, empty landscape, local game export and server releases require 289. |
| 225, 244, 245.2, 254 and 274 | Edit and pack JM2 maps. Create and edit RuneScript files. |

All seven versions support [HUD design and simulation](hud.md). Play the HUD on 289 or 291, or include it in a 289 local game or server release. The available presets depend on the project scripts.

All seven versions can [view and import compatible assets](asset-import.md) from other Content folders, legacy caches and JS5 caches. Availability depends on the asset format and destination limits.

The original 289 example has 534 map squares. Historical checks compare terrain and scenery. Full compilation compares all four streams per square, or 2,136 streams for that example. The 291 example has 542 squares and 2,168 verified streams. Other listed revisions have been checked against available historical map checksums and model files.

### If the number looks wrong

LostEngine checks the project's Git branch, then the list of model IDs. For an unfamiliar project, it assumes 289 when `pack/map.pack` exists and 225 otherwise. If copying a customized template removes the only clue to its revision, LostEngine remembers that revision locally until the model ID list changes or the copy gets its own Git checkout.

If you know the correct revision, save your changes, then choose it from the menu beside **World**. This reloads the same files with that reading profile for the session. The IDs stay unchanged. For a single square, [transfer the map](projects.md#transfer-a-map-square) into a separate project to resolve its asset IDs there.

## Cache compatibility

- **Legacy** (`.dat`). Browse JAG archives and compressed groups. The separate [offline copy tool](cache-browser.md#export-a-legacy-cache-copy) can replace a versioned gzip group in a new 289 folder. Tested with a local 289 build.
- **JS5** (`.dat2`). Browse groups using index versions 5–7 and scan selected archives. Choose a definition profile for 500, 468, 681/682 or Old School 217. Coverage varies by record type. The 500 profile has a matching client source reference and generated tests. A real revision 500 cache remains unverified.

Follow the [cache browser guide](cache-browser.md) to open a cache.
