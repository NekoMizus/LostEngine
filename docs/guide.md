# Editor and build guide

## Choose a project

Open the root of a LostCity Content checkout with its `maps`, `pack`, `models`, `textures` and `scripts` directories. LostEngine remembers the last folder you selected. Set `LOSTENGINE_CONTENT` to override it at launch.

The **World** selector shows the active source revision. Detection uses the Git branch, then the model ID list. For an unrecognized project, the presence of `pack/map.pack` selects 289 and its absence selects 225. Check the selector for custom projects. Choosing another profile reloads the sources for this session.

| Input | Supported operations | Verification |
| --- | --- | --- |
| Content 289 | Edit, pack maps, compile and play | Checked all 534 squares against the supplied historical terrain and scenery checksums. Full builds compare all 2,136 map streams with Engine output. |
| Content 225, 244, 245.2, 254, 274, 291 | Edit JM2 sources and pack maps | Checked matching historical map checksums and decoded available models from local branches. Client playtests cover 289 only. |
| Legacy cache `.dat` | Browse JAG archives and compressed groups | Tested the cache from a local 289 build. |
| JS5 cache `.dat2` | Read index protocols 5 and 6, inspect groups and decode a subset of revision 500 scenery and item fields | Tested generated fixtures. A real 500 cache remains unverified. |

**File → Browse cache** accepts a local directory with `main_file_cache.dat` or `main_file_cache.dat2` and matching `.idx*` files. The file layout selects the assumed profile. JS5 also needs `.idx255`. The browser is read-only. Encrypted groups, extended group IDs and unsupported opcodes have no editor support.

## Edit Content

Search by area, square such as `m50_50`, or world coordinates. The viewport loads the active 64×64 square and available neighbors. Save or discard changes before switching squares. Move scenery within the active square. **Help → Viewport controls** lists the shortcuts.

- Select a placement and press **F** to center it. Use **Tile contents** to choose among stacked objects. **Alt+click** selects terrain beneath scenery.
- Pick scenery, an NPC or an item in **Assets** and click a tile to place it. Choose a floor to paint. The layer list controls spawn markers, upper levels, the tile grid and a collision preview.
- Open **Edit definition** for fields or raw source. **Duplicate** on scenery, NPCs and items adds the definition and a new ID in the corresponding `.pack` file. **References** searches scripts for the symbol and shows scenery placements in the active square.
- Use **Spells** for spell rows and **Source files** for RuneScript. Linked animation sequences support playback and frame scrubbing. The 3D view approximates lighting, materials and collision. Check gameplay in the client.

Review each source diff before saving. A conflicting external change blocks the write. Keep any edits you want to reapply, discard the stale draft and use **File → Reload project**. Raw definitions and scripts can still contain compiler errors. **View → Diagnostics** lists missing asset files, including 14 model IDs without matching OB2 files in the supplied 289 checkout.

### Edit groups and paint with brushes

- In **Select**, Shift+click scenery in the viewport, **Objects** or **Tile contents** to add or remove placements. The last added object is the pivot. Use **M** and click to move the group, arrow keys to nudge, **R** to rotate or **Delete** to remove it.
- **Ctrl+C** copies the selected scenery into the editor. **Ctrl+V** starts a paste preview. Click to place a copy, repeat to stamp more copies and press **Esc** to finish. The clipboard keeps shapes, rotations and relative positions until project reload. A move or paste needs every placement origin inside the active square and on a valid plane. Red previews indicate an invalid destination.
- **Sample** (**I**) picks scenery with its current shape and rotation. Alt+click in Sample mode to pick the floor beneath scenery. The overlay takes priority over the underlay.
- Choose a **1×1**, **3×3** or **5×5** brush for floors or scenery. Click or drag to mark tiles and release to apply. A stroke affects each tile once, clips at the square edge and takes one **Ctrl+Z** to undo. Scenery adds one placement per tile, so large models may overlap. Middle-drag pans while a brush is active.
- **R** or **[** and **]** turn the preview while placing, moving or pasting scenery. NPCs and ground items use single-click placement.

## Build and play

**Pack map** and **Build → Pack all maps** use LostEngine's JM2 encoder. Each export contains terrain (`m`), scenery (`l`), NPCs (`n`), ground items (`o`), a `server/maps` store and a CRC manifest. Revisions from 244 onward also get gzip client maps. The 225 exporter omits the older client preload archive.

Full builds require a trusted revision 289 Engine checkout at `.ai/LostCity/Engine` when building the desktop app. Keep this checkout present for **Play**, which uses Engine's bundled client and local key. To disable integration, set `LOSTENGINE_STANDALONE=1` before running `npm start`.

- **Build → Compile project · 289** takes a private snapshot and runs the local Engine packer and RuneScript compiler there. It can reuse a previous build from the same session. **Clean compile** starts from scratch. Find generated data in `data/pack` and compiler output in `build.log`.
- **Play** compiles saved sources and starts a world on a temporary loopback port. Use **Existing User** with throwaway local credentials such as `preview` and `local`. Close the playtest window to stop the world. Saves stay inside that build.
- Desktop exports go into the `builds` directory under Electron's LostEngine user data. Use **Show files** after building to locate the output. Each full build can use about 190 MB. Remove old build folders when you no longer need their outputs or local saves.

## Command line

Run from the repository root. The first command compares an unchanged checkout with Engine's historical CRCs without writing output. For an edited project omit the historical CRC file and choose a separate output directory.

```sh
npm run pack -- .ai/LostCity/Content - .ai/LostCity/Engine/data/raw/maps.crc
npm run pack -- .ai/LostCity/Content .lostengine/builds
npm run pack:full -- .ai/LostCity/Content .lostengine/builds
```

## Development

```sh
npm run check
npm test
npm run test:desktop
```

Vitest runs format, save, packing and generated cache tests. Checkout comparisons require the unmodified 289 Content and Engine fixtures. Playwright uses a disposable copy of 289 Content and a separate Electron profile. It needs a display. Without the Engine bridge it exercises standalone editing and map packing. With the bridge it also compiles, logs in locally and inspects the built cache.

The Electron process and worker live in `apps/desktop`. The worker owns file access, an in-memory SQLite source index and builds. The React editor talks to it through the preload API in `packages/core/api.ts`. Source codecs, revision selection, cache reading and map exports live in `packages/formats`, `packages/revisions`, `packages/cache` and `packages/packer`. The Three.js viewport, editors and shared controls live in `packages/renderer`, `packages/editors` and `packages/ui`.
