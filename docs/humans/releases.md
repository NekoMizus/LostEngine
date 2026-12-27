# Prepare a server release

Use **Build → Server releases** to prepare a revision 289 world on Linux x64. Each release holds verified game data. The operator controls when to switch and when to start or stop the service. The supplied launcher uses loopback only. External hosting and networking are outside the editor.

## Set up four separate folders

1. [Export a local game](building-and-playing.md#export-a-local-game) with this editor. Keep that installation intact. Its launcher and dependencies must match the editor. You can reuse it for later data releases with the same runtime.
2. Prepare the separate trusted **operator** folder with the client, page template and matching key listed in the export instructions. Add `server.json` as shown below.
3. Create an empty **releases** folder for managed builds.
4. Create a **players** folder and put its absolute path in `server.json`. Set `members` to `false` for a free world. Keep the four folders outside Content and the editor's build and settings folders. Use independent directories without links.

```json
{"revision":289,"members":true,"players":"/home/operator/game-saves"}
```

Only those three settings belong in this file. Keep account information and secrets out of releases. Back up player data before changing game versions. Rolling back a release leaves player data as it is.

## Stage and activate

1. Save your work. Open **Server releases** and pick the runtime installation, operator folder and releases folder. **Check releases** shows the active and previous IDs, the service lock and free space.
2. Choose **Review saved build**. A fresh compile checks every map stream. Compare the dry run with the active release. A checksum change appears even if a file's size stayed the same. Nothing has been staged yet.
3. Choose **Stage and test**. The editor starts an isolated world with disposable saves, requests its cache checksum table and waits for shutdown. A successful check publishes a new read-only release. The active ID stays the same.
4. Stop the managed service and wait for it to exit. Choose **Check releases** and select the staged ID again if necessary. Choose **Activate release**. The editor rechecks the files and starts a second isolated test before changing the active ID.

Run this from the runtime installation with Node.js 24 or newer. Replace both paths.

```sh
node start.mjs /path/to/operator --releases /path/to/releases
```

Expect the active ID and a local address. Without `--releases`, the launcher uses the original local game and its own saves. Press **Ctrl+C** once and wait for shutdown. Managed saves are in `main/` under the configured player folder.

## Switch back

For example, activate a release, change a login message, save, then review again. Expect `data/pack/server/script.dat` in the comparison. Stage and activate the second release. With the service stopped, choose **Roll back to** followed by the earlier ID. The first ID becomes active again and the second becomes the rollback target.

**Review staged release** lets you inspect an existing ID after reopening the editor. A damaged file, incompatible runtime, failed readiness check or service lock prevents switching. Use the matching installation and restore damaged files from a known good backup. After a crash, verify that the recorded processes have stopped before clearing stale `service.lock` in releases or `.running` in the player folder. The lock protects services started with the managed launcher. Other service managers must honor the [same lock](../ai/releases.md).
