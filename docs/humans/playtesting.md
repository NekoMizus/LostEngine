# Playtest a 289 or 291 world

Choose **Build → Playtest tools** or click the gamepad next to **Play**. The right panel shows the current world and its client numbers. Use the gamepad again to return to the usual inspector.

For a live world, first check the [Engine setup](building-and-playing.md#when-compile-or-play-is-unavailable). The examples below use 289. The [melee calculator](#compare-melee-fights) works with 289 Content alone.

## Try an unsaved edit

1. In Lumbridge, select the tree at `3225, 3232`. Press **Right Arrow** to move it east.
2. Click **Play draft** on the toolbar or in **Build**. Sign in through **Existing User** with disposable details. Go to the tree. Expect to see it at `3226, 3232`.
3. Close the last client. The editor still has the moved tree selected. Press **Ctrl+Z** to put it back.

Each launch has a draft number. LostEngine copies the project, checks the original text and pending IDs, then applies the whole edit to the copy and compiles it. A linked island includes its new characters, map label, destination and ferry berth. You can also choose **Play draft** in a changes review or directly in the source editor. Finish any pending form edits first.

The draft starts muted. Closing the last client, replacing the world or closing the editor removes the temporary build and its player saves. **Cancel playtest** stops compilation. A failed compile leaves the source and undo history available. Check the reported file and line. If a file changed on disk, preserve your draft before [resolving the conflict](saving.md).

Keep using [Pack, Compile or Play](building-and-playing.md) for saved files. A draft never becomes your latest export. Editing the source again does not change an already running draft.

## Share one world between clients

1. Choose **Start muted** in Playtest tools or use **Play muted** on the toolbar.
2. Choose **Add test client**. Sign in separately with two different throwaway names. Each numbered window has its own temporary browser storage. Keep real credentials out of test worlds.
3. Bring the players together. Trade an item, accept on both sides, then confirm on both sides. Check both inventories. Close client 1. Client 2 stays in the same world.

Up to four windows share one compiled world and its sound setting. Client numbers identify windows. Players appear separately after login. **Stop all**, closing the last client, changing projects or starting a new Play stops the current world. A saved build can retain its player saves.

## Follow a player or NPC

Select a map tile near the subject, open **Entities** and search by display name, kind or runtime index. For example, search for **Cook** near Lumbridge Castle.

- Choose a result to compare its first observed tile with its current position, plane, movement and health. **Center** moves the camera once. **Follow** keeps it on the subject. For an NPC, click **Spawn** to stop following and center on the actual starting tile, even if the NPC had already moved when you found it. Click the result again to clear tracking.
- Blue rings mark NPCs, green rings mark players and orange marks the tracked entity. Switch to its plane to see its marker. **Definition** opens the indexed NPC source when available. Resolve any pending map review before opening another source.
- The list samples up to 96 entities within 24 tiles on the same plane. Tracking moves the search area with the subject. A despawn, disconnect or reused index ends tracking. Choose the new occupant explicitly.

These rings are live observations. Editing a spawn still uses the map inspector. Hiding the panel, changing tabs or opening a dialog pauses sampling and clears the rings.

## Set up a test player

Before launching, check **Enable test controls** in Playtest tools. The setting applies to one launch. Stop an existing world first to enable it. Sign in, choose **Console** and select the intended **Test player**. Check the name and position before each action.

- Select a walkable tile and use **Teleport**. The button shows the destination. A blocked or unloaded tile leaves the player in place.
- Type `coins` in **Item symbol**, set **Quantity** to `12` and choose **Give item**. The history shows the amount added and the new inventory total. Use the symbol suggestions and a whole amount from 1 to 1,000,000. If the entire amount cannot fit, nothing is added.
- **Restore health** refills a living player's hitpoints. Wait for a defeated player to respawn.

**Console help** summarizes the controls. The panel keeps the last eight successful actions for this session. Actions can persist in the build's player save. The editor offers these commands only for its own local world.

## Test Cook’s Assistant

Enable controls before launch, sign in and choose **Quest**. Select a player and check the current and proposed values of `%cookquest`.

| Stage | Expected result on the next interaction |
| --- | --- |
| 0 · Unstarted | The Cook asks what to do. The journal describes where to start. |
| 1 · Active | The Cook asks about ingredients. The journal checks the inventory. |
| 2 · Completed | The Cook asks about adventuring. The journal describes the finished cake. |

Choose **Active → Apply stage**. Close any old dialogue and reopen the journal to read the new branch. Try **Completed**, then **Restore original**. The first successful change captures the original variable for that player connection. Restore before signing out. Reconnect to refresh the quest list color if needed.

Changing the stage grants no items or XP. Restoring the variable leaves inventory, XP, other variables and world effects intact. **Refresh** reads the current stage again if the game changed it. A missing persistent integer, unexpected completion constant or unknown stage blocks changes.

## Reload a saved script

1. Start saved **Play muted**. Talk to the Cook with the quest unstarted. Note your position and inventory.
2. Open `scripts/areas/area_lumbridge/scripts/cook.rs2` in the editor. Change the greeting, review it and save the file.
3. In Playtest tools choose **Reload scripts**. Expect **Scripts v2** after the first successful reload. Finish any open dialogue and talk to the Cook again. The new greeting appears on the same character.

Reload uses saved edits to existing `.rs2` files. It compiles a separate copy and switches scripts between ticks. An open conversation can finish its current instructions. A compilation error keeps the previous working scripts. Check the named file, fix it and retry. Restart Play for new or removed scripts, changed declarations, IDs, maps, definitions, constants, client assets or other inputs. Draft and debug worlds require a new launch.

## Trace an NPC conversation

Open a saved `.rs2` file and choose **Source**, then **Debug script**. This starts a muted world with debugging enabled. For the Cook, place the caret on the executable `~chatnpc` greeting and click **Breakpoint** with the displayed line number. Sign in and talk to the Cook with the quest unstarted.

The pause panel highlights the next line and shows the compiled instruction position, call stack and typed local slots. **Step** follows execution to another line, including a called procedure. **Continue** resumes until the next breakpoint. Use **Remove breakpoint** on a bound line to turn it off. Playtest tools lists the breakpoints.

All players pause together. To protect the client connection, pauses share a nine-second budget per world tick. Running out of time resumes play and clears the breakpoints. Closing the last client ends the session. The debugger is read-only. It shows up to 16 frames and the first 16 slots of each local type in the current frame, with long strings shortened. Up to 32 source lines can be bound. Comments and headers may have no instruction. Save and relaunch after editing the source.

## Compare melee fights

1. In **Assets → NPCs**, search for `al_kharid_warrior`. Choose **Edit definition → Combat** and change `slashdefence` from 15 to 40. Leave the change unsaved.
2. Choose **Simulate**. Keep the four player levels at 20, enter `bronze_sword` under **Equipment** and click **Equip**. Select **Aggressive · slash**. The NPC defense roll should rise from 1,027 to 1,352 and the player's hit chance should fall from 72.6% to 63.9%.
3. Keep seed 289 and 1,000 trials. Click **Run trials**. Compare win rates, median duration and the middle 80% of winning times (P10 to P90). Repeat with the same inputs for the same estimates. **Cancel trials** ends a run.
4. Follow the NPC, equipment, style or parameter links to inspect saved source. Switch back to **Combat** to change the draft again. The calculator never writes to Content.

The same loadout applies to both columns. Equipping an item replaces anything occupying its slots. Empty hands attack every four ticks. Choose levels from 1 to 99, a seed from 0 to 4,294,967,295 and up to 5,000 trials. Each fight starts adjacent at full health with a player swing on tick 1. **NPC retaliates** starts the opponent on tick 2. The player acts first on a shared tick. Timeouts after 3,600 ticks count separately from losses. Zero possible player damage is flagged as unwinnable.

The table models revision 289 basic melee. It uses the style table, levels, equipment bonuses, NPC parameters and their declared defaults. Hit chance includes successful rolls that deal zero damage. Damage per swing and per second are averages before overkill. The model assumes the player can wear the gear and both combatants can attack. It omits movement, healing, prayer, boosts, special attacks, poison, special item effects and custom AI. [Calculation order and rounding](../ai/playtesting.md#basic-melee) explain the numbers. Check unusual encounters in Play.
