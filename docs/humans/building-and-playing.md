# Pack, compile or play

Save your work first. Pick the action that matches what you want to check.

| Goal | Control | Result |
| --- | --- | --- |
| Export the area on screen | **Pack map** | One map square |
| Export every area | **Build → Pack all maps** | All project squares |
| Check scripts and build the game data | **Build → Compile project · 289** | A game cache and server data |
| Try your changes in the game | **Play** | A local game window |
| Test without sound | **Play muted** | A local game window with all audio muted |

## Find your map files

Click **Pack map**. After **Map build complete**, click **Show files**. For Lumbridge, look for four files called streams. Each describes a different part of the square.

| File | Contents |
| --- | --- |
| `m50_50` | Ground and floor tiles |
| `l50_50` (lowercase L) | Trees, walls and other scenery |
| `n50_50` | Character starting points |
| `o50_50` | Items on the ground |

The folder also contains `server/maps` and a list of file sizes and checksums in `manifest.json`. From revision 244 onward, terrain and scenery also have compressed `.gz` copies. Revision 225 skips the older client preload archive.

## Compile a revision 289 project

Compilation checks scripts and builds game data from a private copy of the saved project. Choose **Build → Compile project · 289**. It can reuse work from this session. Use **Clean compile** to start fresh if you're checking a build problem.

When you see **Project build complete**, choose **Show files**. The game data is in `data/pack`. The compiler's messages are in `build.log`. If compilation fails, check the on-screen error before retrying.

## Try the game

1. Click **Play** for normal sound or **Play muted** for silence. On a narrow toolbar, **Play muted** is the crossed-out speaker next to **Play**. You can also choose **Build → Play muted**. LostEngine compiles the saved project and opens a local world on this computer.
2. Choose **Existing User**. Use throwaway details such as `preview` and `local`. Keep personal passwords out of playtests.
3. Check your changes in the game. Close the playtest window to stop the world. Its player saves stay with that build.

Muting applies only to that playtest window, starting before the game loads. It leaves your system volume unchanged. To play with sound again, close the window and click **Play**.

The editor stores exports under `builds` in its user data folder. A full build can use about 190 MB. Use **Show files** to locate the folder. Keep any exports and player saves you want before removing old builds.

## When Compile or Play is unavailable

Map packing works on its own. Full compilation needs a trusted revision 289 Engine-TS folder at `.ai/LostCity/Engine` inside LostEngine when the editor is built. Play also needs the bundled client, its page template and the local key in that folder.

Ask the project maintainer for the prepared Engine checkout if you don't have it. Restart with `npm start` after setup. Check [compatibility](compatibility.md) and [troubleshooting](troubleshooting.md) if the buttons stay dimmed.
