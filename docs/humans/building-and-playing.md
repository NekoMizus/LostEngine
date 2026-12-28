# Pack, compile or play

Save first for packing, compilation and normal Play. Choose [Play draft](playtesting.md#try-an-unsaved-edit) to keep experimenting without saving.

| Goal | Control | Result |
| --- | --- | --- |
| Export the area on screen | **Pack map** | One map square |
| Export every area | **Build → Pack all maps** | All project squares |
| Check scripts and build the game data | **Build → Compile project** for your revision | A game cache and server data |
| Try your changes in the game | **Play** | A local game window |
| Test without sound | **Play muted** | A local game window with all audio muted |
| Test a [minimap HUD](hud.md) | **UI → HUD Designer → Review files → Play HUD draft** | A muted copy with the reviewed orbs |
| Try a pending map or source edit | **Play draft** | A temporary, muted copy of the world |

For an [empty landscape](projects.md#start-an-empty-landscape), click **Map only · Check Play** to see unresolved login, respawn and script destinations. You can still pack maps while you migrate gameplay.

## Find your map files

Click **Pack map**. After **Map build complete**, click **Show files**. For Lumbridge, look for four files called streams. Each describes a different part of the square.

| File | Contents |
| --- | --- |
| `m50_50` | Ground and floor tiles |
| `l50_50` (lowercase L) | Trees, walls and other scenery |
| `n50_50` | Character starting points |
| `o50_50` | Items on the ground |

The folder also contains `server/maps` and a list of file sizes and checksums in `manifest.json`. From revision 244 onward, terrain and scenery also have compressed `.gz` copies. Revision 225 skips the older client preload archive.

## Compile a 289 or 291 project

Compilation checks scripts and builds game data from a private copy of the saved project. Choose **Build → Compile project · 289** or **Compile project · 291**. LostEngine reuses work from this session only for the same folder, revision and compiler. Switching projects or revisions stops Play and starts the next compilation clean. Use **Clean compile** to start fresh if you're checking a build problem.

When you see **Project build complete**, choose **Show files**. The packed game data is in `data/pack`. `data/hud.json` holds the compiled minimap HUD or `null` when disabled. The compiler's messages are in `build.log`. If compilation fails, check the on-screen error before retrying.

## Try the game

1. Click **Play** for normal sound or **Play muted** for silence. On a narrow toolbar, **Play muted** is the crossed-out speaker next to **Play**. You can also choose **Build → Play muted**. LostEngine compiles the saved project and opens a local world on this computer.
2. Choose **Existing User**. Use throwaway details such as `preview` and `local`. Keep personal passwords out of playtests.
3. Check your changes in the game. Use [Playtest tools](playtesting.md) to inspect the world or open another client. Closing the last client stops the world. Player saves from saved Play stay with that build.

All clients in the world share the launch sound setting. Muting begins before the game loads and leaves system volume unchanged. Click **Play** for a new world with sound.

The editor stores exports under `builds` in its user data folder. A full build can use about 190 MB. Use **Show files** to locate the folder. Keep any exports and player saves you want before removing old builds.

## When Compile or Play is unavailable

Choose **Build → Runtime status** to see the two checks. Map packing works on its own. Full compilation needs a trusted Engine-TS checkout for the selected revision when you build the editor. Play also needs the matching client, page template and private key. If the client is missing or from another revision, you can still compile.

| Revision | Default Engine folder inside LostEngine |
| --- | --- |
| 289 | `.ai/LostCity/Engine` |
| 291 | `.ai/LostCity/Engine-291`, verified Engine-TS commit `4da090d` with its bundled client |

With a single 291 checkout you can also use `.ai/LostCity/Engine`. Keep Engine and client files separate from Content. Use a trusted copy of the indicated revision. To keep 291 elsewhere, run this from the LostEngine folder with your own paths.

```sh
LOSTENGINE_ENGINE_291=/path/to/Engine-291 LOSTENGINE_CONTENT=/path/to/Content-291 npm start
```

If the client lives separately, set `LOSTENGINE_CLIENT_291` to the folder containing `public/client`, `view/client.ejs` and `data/config/private.pem`. The variables ending in `_289` work the same way for 289. Keep the key private.

With the original 291 Content open, expect **Compile · Ready** and **Play · Ready**. Compile and check for 2,168 verified streams. Choose **Play muted**, sign in, and search for the Cook under **Playtest tools → Entities** in Lumbridge. His spawn is at `3209, 3215` on plane 0.

Ask the project maintainer for the prepared Engine checkout if you don't have it. Restart with `npm start` after setup. Check [compatibility](compatibility.md) and [troubleshooting](troubleshooting.md) if the buttons stay dimmed.

## Export a local game

Use a saved revision 289 world and the local compiler to make a game folder for **Linux x64 with Node.js 24 or newer**. The exported world runs without the editor, an npm install or a Content checkout. Keep it for local play. Hosting and distribution rights are separate.

1. Save your changes and choose **Build → Export local game**. LostEngine builds a fresh copy and verifies the map streams. Review the file list and sizes. Filter for `server/maps` to find the world store and its index. Hover over a file for its checksum.
2. Choose **Export to new folder**. Give it an unused name outside Content and your build folders. The editor verifies the copy and shows its path. Read `START.txt` there.
3. Supply a separate trusted operator folder with the matching 289 files below. An existing trusted Engine checkout with these files works. Keep the key private. The page template runs code on your computer.
4. In the exported folder, run the command below with your operator path. Open the printed address in your browser and sign in with throwaway details. Check a saved change, such as a moved tree.

```sh
node start.mjs /path/to/operator
```

| Operator folder | Required files |
| --- | --- |
| `public/client/` | `client.js`, `ondemandworker.js`, `tinymidipcm.wasm`, `SCC1_Florestan.sf2` |
| `view/` | `client.ejs` |
| `data/config/` | `private.pem` matching the client's login key |

The game listens only on this machine. Press **Ctrl+C** once in the terminal and wait for shutdown. Back up `players/main/` inside the export while stopped. Start again with the same command and username to resume. Each new export starts with no player saves.

A missing prerequisite or changed file stops startup. Restore the matching operator files or export a fresh folder. The [manifest](../ai/local-game.md) checks file integrity. Only launch games from a trusted source.
