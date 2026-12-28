# Design gameplay

Open a [practice copy](installation.md) of revision 289 Content. Save or discard pending map edits first. The **Gameplay** menu creates linked scripts and definitions. Routes, patrols, cutscenes, checkpoint runs and [custom skills](#create-a-custom-skill) include a map for choosing tiles. For a [boss encounter](#design-a-two-phase-boss), place the new NPC after creation. Every tool has a review before anything is written.

## Pick tiles and review files

1. Choose a tool and enter a unique name. Start with a letter and use up to 24 letters, digits, spaces or hyphens. Within a tool, `Night Boat` and `night-boat` use the same filename. Custom skills use a separate **Skill symbol** for filenames.
2. Click tiles in the highlighted order. Drag to pan, right-drag to orbit and scroll to zoom. For a precise position, enter world **X** and **Z**, select the plane and click **Set tile**. **Go** only moves the view. Select a filled row to replace that point. **P0** means plane 0.
3. Choose **Review files**. Check the map rows, ID allocations, new definitions, script and any collision warnings. **Back to design** returns to the controls. Choose **Create** for the displayed activity to write the whole batch and reload the project. This clears map undo history.
4. Use [**Build → Compile project · 289** or **Play muted**](building-and-playing.md). Map packing alone leaves scripts and definitions out. To inspect the result later, look for the displayed filename under **Assets → Source files**.

**Keep draft**, the close button and **Esc** keep one unfinished design per tool in memory. Reopen it from **Gameplay**. **Discard design** clears that draft. Closing LostEngine or switching projects or revisions loses these drafts. After creation, use the ordinary source and map editors for further changes.

If a reviewed file changes, the save stops and keeps your design. Choose **Keep draft**, **File → Reload project** and reopen the design. Check the latest tiles, reselect a changed spawn and review again. If a rollback error names files, inspect those files before retrying.

## Connect two destinations

1. Choose **Gameplay → Travel route**. Name it `Swift`, set **Coins each way** to 12 and check **Members only**. Leave the fare at 0 for free travel.
2. In the standard Lumbridge map, set the following points on plane 0.

| Row | X | Z |
| --- | ---: | ---: |
| A · Travel NPC | 3221 | 3218 |
| A · Arrival | 3222 | 3218 |
| B · Travel NPC | 3233 | 3218 |
| B · Arrival | 3232 | 3218 |

3. Review the two spawns in one map file and create the route. On a members’ world, try **Travel** without coins. You should stay put. With 24 coins, travel from A to B and back. Each trip costs 12 and leaves you at the other end’s arrival tile.

Each arrival must touch its NPC on the same plane. The two ends can use different squares and planes. Choose distinct, open tiles. The southern Port Sarim berth stays available for [Codexia](islands.md). Each route uses its own stationary sailor type. **Members only** checks the world in both directions.

## Draw an NPC patrol

1. Choose **Gameplay → NPC patrol** and name the route. Use **Go** to focus a square. Choose a stationary spawn from the list or click a green marker. Entries with conflicting scripts are disabled. If spawns share a tile, choose the source row. The spawn becomes stop 1.
2. Click two more open tiles a few steps apart. Set **Wait 2** to 2. Each tick is 0.6 seconds. Follow the arrows and check any detours. The trash button beside a stop removes it and recalculates the route.
3. **Loop** returns directly from stop 3 to stop 1. **Reverse** visits 1, 2, 3, 2, 1. Review the changed NPC row and create the patrol.
4. In Play, watch two circuits. The walker pauses for two ticks at stop 2. Other spawns of the original type keep their old behavior.

Use 2–16 stops on one plane with at most 31 tiles between successive stops, including the return leg. Waits can be 0–600 ticks. The tool supports stationary single-tile NPCs with a walking animation. It refuses existing hunts, timers, patrols and conflicting handlers. To try a shared type, [place two copies](objects-and-spawns.md) of `banker1` on open ground and save first.

The preview checks terrain, scenery and stationary NPCs that block the walker. Unknown or unreachable paths need different stops. The walker yields to combat and tries to rejoin a reachable turn. Moving actors can delay it. It never teleports to catch up.

## Direct a cutscene

1. Choose **Gameplay → Cutscene**. Name it `Castle` and put the scene NPC at `3220, 3225` on plane 0.
2. Put the first camera at `3220, 3221`, looking at `3222, 3227`. Enter a line of dialogue and set the duration to 2 ticks.
3. Choose **Add shot**. Put the second camera at `3226, 3222`, looking at `3223, 3229`. Give it a delay of 1 tick, duration of 3 and a second line.
4. Use **Play preview**, **Pause preview**, the slider or the shot buttons. The second shot starts at tick 3. **Reset preview** restores the picking view. Leaving the designer preserves the main editor camera and selection.
5. Review and create the scene. In Play, choose **Watch** on the new NPC. The player sees the lines in chat, regains camera and movement control after six ticks and can start again.

Heights are above terrain in game units, with 128 units per tile. Delays precede each shot. Use 1–8 consecutive shots, up to 100 ticks total. Keep cameras and look targets on the trigger plane within 14 tiles of the NPC. A shot needs two distinct tiles. The editor’s orthographic preview approximates the client’s perspective and movement. The first shot cuts into place and later shots move toward their targets. Very short shots can end while the client is still moving.

The sequence holds player control during its delays. A change of player position or recent combat ends it at the next tick. A cleanup timer also resets the camera when the player becomes available after an interrupted sequence.

## Create a timed checkpoint run

1. Choose **Gameplay → Checkpoint run** and name it `Sprint`. Choose two checkpoints, set a 20-tick limit (12 seconds) and enter `Well done!` as the completion message.
2. On plane 0, use Z `3228` throughout. Set Start, Check 1, Check 2, Finish and Return at X `3218`, `3220`, `3222`, `3224` and `3225`. Use the arrows beside checkpoints to change their order. Changing the count clears Finish and Return.
3. Review the named pillar placements and two temporary player variables. Create the course and launch **Play muted**.
4. Use **Tag** on **Sprint - Start**. Try finishing early, then tag **Sprint - Check 1**, **Sprint - Check 2** and **Sprint - Finish** before tick 20. Expect the completion message, elapsed ticks and a move to Return if it is still open. A second finish requires a fresh start.
5. To stop a test run, use **Abandon** on any course pillar. Timeout and logout clear progress too. Tagging Start again during a run leaves the clock running.

Use 1–15 checkpoints, one plane and 1–6000 ticks. The map arrows show order. Check walking access around the pillars in Play. Each marker has a dedicated copy of the agility arena ticket pillar. Timing and progress are individual. There are no teams or prizes.

## Design a two-phase boss

1. Choose **Gameplay → Boss encounter**. Name the boss `Night Warden` and use `guard1` for **Base NPC**. Choose an attackable NPC without a timer or competing combat script. For example, `guard2` already has its own ranged handlers.
2. Set **Max HP** to 100 and **Below (%)** to 50. Choose **Stab**, a melee cooldown of 5 ticks, **Steel arrow** and a ranged cooldown of 3 ticks. Selecting a projectile sets a suggested ranged animation. Change either animation by sequence symbol and use the play button or frame slider to check it on your NPC. Equipment stays part of the model.
3. Enter a **Transition message**. Click **At 50 HP**. The boss still uses melee. Click **Below · 49 HP** to see the line and the ranged attack. **Heal** restores health and keeps phase two. **Defeat** stops attacks. **Respawn** starts a fresh life in melee. For a fractional threshold, the two buttons use the nearest living HP totals on either side.
4. Choose **Review files**. Check the new NPC ID, inherited drop script, linked animations and the four changes. Choose **Create boss encounter**. Original monsters, other guards and existing map placements stay unchanged.
5. In **Assets → NPCs**, search for `boss_night_warden` and [place two copies](objects-and-spawns.md) on open ground. Save, compile the project and try **Play muted**. Damage one until it changes phase. The other should still start in melee. A lethal hit skips the transition. Each kill uses the normal credit and drop rules.

The boss stands still until attacked and can chase a target. Switching attacks respects the previous cooldown. One tick lasts 0.6 seconds. Set the ranged distance to 2–10 tiles and each cooldown to 1–100 ticks. The preview shows the phase and animation at a chosen HP. Test accuracy, line of sight, timing and loot in Play. A sequence can exist but fit a different skeleton.

## Create a custom skill

Use **Gameplay → Custom skill** in revision 289. The Surveying example puts a new landmark in your world. Each player keeps their own XP in a permanent player variable. Choose **Progress** on the landmark to see the level, total XP, next threshold and unlock. The native Skills tab stays unchanged.

1. Keep the name `Surveying` and symbol `surveying`. Put the landmark at `3221, 3218` on plane 0 in the standard Lumbridge map, or choose another open tile with a walkable side. If you created [Swift](#connect-two-destinations), use `3224, 3218` to leave the sailor and arrivals clear. Choosing `3222, 3218` will flag the route during review so you can move the marker.
2. In the preview, choose **Survey +10** twice. The level goes from 1 to 3 and **Triangulate +30** becomes available. Try it to reach level 5. Use **Reset preview** or choose a level to try another starting point. The preview changes no player saves.
3. Choose **Review files**. Check the new scenery and player variable IDs, two definitions, map placement and `skill_surveying.rs2`. Choose **Create custom skill**, then [**Play muted**](building-and-playing.md).
4. Reach the marker. Right-click it and try **Triangulate** at level 1. It requires level 3. Start **Survey**, then walk away immediately. **Progress** should still show 0 XP. Complete two surveys by standing still for three ticks each. Check for 20 XP and the unlock.
5. Log out and back in with the same throwaway name in the same world. Expect level 3. Try [another client](playtesting.md#share-one-world-between-clients) with a different name to see level 1. On the first player, **Triangulate** gives coordinates and reaches 50 XP. Further readings still give coordinates at the cap.

For another skill, choose a unique symbol starting with a lowercase letter. Use up to 24 lowercase letters, digits or underscores. Set two different action labels of 1–16 letters, spaces or hyphens, starting with a letter. **Progress**, **Hidden**, **Examine**, **Walk here** and **Cancel** are reserved. Both actions use the same delay of 1–100 ticks. One tick lasts 0.6 seconds. New interactions, combat, moving and logging out can interrupt training.

Use **Add level** and **Remove last level** for 2–99 levels. Level 1 always starts at 0 XP. Enter increasing totals for subsequent levels and choose an unlock from level 2 onward. Use whole numbers from 1 to 2,147,483,647 for positive thresholds and awards. XP stops at the final threshold even if one action crosses several levels.

The landmark uses the ticket pillar model. [Place more copies](objects-and-spawns.md) of `skill_surveying` for additional training sites. They share progress for the same player. The wizard only creates new files. To customize existing code, open the generated script under **Assets → Source files**. Keep the player variable ID stable so existing saves keep their XP. Starting a new Play build uses its own saves.
