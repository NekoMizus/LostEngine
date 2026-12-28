# Edit or duplicate a definition

A **definition** is a shared description of something in the game. For example, a tree can have a name, a description and a 3D model. Editing that definition can change every tree that uses it. To change just one tree's position, [move its placement](map-editing.md).

You can [install an inspector](projects.md#install-an-inspector) to group existing NPC or item fields beside **Fields** and **Source**.

## Check where a design is used

1. Select a tree or choose an asset at the bottom.
2. Click **References**. Scenery entries with a map pin show placements in the current square. Click one to visit it.
3. File entries show places where the asset's internal name appears in scripts. Click one to inspect the source. The search returns up to 200 matching lines, so the list may be incomplete.

## Make your own copy

Use a practice project for this exercise. Save any pending map changes first.

1. Choose **Assets → Scenery** and click **Tree**. Scroll down in the Inspector and click **Edit definition**.
2. In **Fields**, click **Duplicate**. Enter `practice_tree` for **New symbol**. A symbol is the unique name used in files. Use letters, numbers and underscores.
3. Change the copy's `desc` field to `A practice tree.`
4. Click **Review changes**. Check that the new section starts with `[practice_tree]` and the extra ID entry goes to `pack/loc.pack`.
5. Choose **Save file**. After the project reloads, search **Scenery** for `practice_tree`. Select it to check its description. You can now [place it](objects-and-spawns.md).

Duplication is available for scenery, NPCs and items. It creates a new design. Existing trees still use the original. The new design may share the original model.

## Change the original

When a shared change is intended, edit **Fields** directly. **Source** shows the whole text file, which may contain many definitions. Always check the review for unintended changes. For revision 289, [compile the project](building-and-playing.md) to check for errors after saving.

## Design an NPC

In revision 289, choose **Assets → NPCs**, select a character and click **Edit definition**. **Editing shared NPC** means saving will change every spawn of this character. To move a single instance, [edit the spawn](objects-and-spawns.md#edit-one-spawn).

The supported game clients can display NPC types 0 through 2047. Once the last ID is assigned, LostEngine blocks new NPC definitions, including copies and NPCs needed for island generation. You can still place existing types.

### Give Zeke a new hat

1. In a practice copy, search for `zeke` and open **Edit definition**. Choose **Duplicate** and enter `practice_zeke` as the **New symbol**. You can keep the display name Zeke.
2. Under **Body models**, replace `model8` with `man_hat_arabian`. Type part of the symbol for suggestions. Toggle **Original** and **Draft** to compare the hats. Drag the picture to turn the character or [play an animation](models-and-animations.md).
3. Under **Actions**, change `op1` to `Greet`. The copy has no matching greeting script. The original uses `[opnpc1,zeke]`. Trade in `op3` still matches the shared `shop_keeper` category.
4. Choose **Review changes**. Expect one new section and one new ID in `pack/npc.pack`. **Cancel** returns to the draft. **Cancel copy** in the editor restores any edits made before duplication.
5. Choose **Save file**. The copy becomes the active placement tool. Click the map once to [add a spawn](objects-and-spawns.md#set-a-starting-point), press **Esc**, then review and save the map separately. [Compile](building-and-playing.md) to check the project.

Action text sets a menu label. To make **Greet** do something, [write a RuneScript handler](scripts-and-spells.md) for the new symbol. The editor looks for operation and approach scripts by slot, checking the NPC first, then its category, then global scripts. A match shows the source location. It cannot tell whether the script's conditions will be met in play. Combat behavior stays in RuneScript.

### Edit the details

- **Body models** and **Chat heads** use separate numbered parts. Only the body appears in the preview. **Recolors** pairs each source color with a replacement. Add a part or pair at the end, or remove the last one to keep numbering intact.
- **Animations** accepts an idle sequence and either one walk sequence or four in source order. Missing model and sequence symbols stay editable. The preview uses available assets. Saving with missing links can cause compilation to fail.
- **Base stats** accept 0–5000. **Respawn** accepts 0–12000 ticks. Each tick is 0.6 seconds. Omitted stats default to 1 and the respawn rate defaults to 100 ticks. Defaults remain absent until entered. Use the remove button to restore a default.
- **Additional fields** keeps repeated parameters separate. **Source** edits the shared file or, while copying, just the new section's body. Set the copy's header through **New symbol**. Save changes outside the selected NPC before duplicating it. Other revisions use the general fields editor.

## Configure monster combat

In revision 289, **Fields**, **Combat** and **Source** share one draft. Editing a shared NPC changes every spawn of that definition. Use a practice copy of Content for this example.

1. In **Assets → NPCs**, search for `al_kharid_warrior` and choose **Edit definition → Combat**.
2. Expand **RuneScript handlers**. Open the NPC's retaliation handler to see how it calls other warriors for help. Choose **Back to combat**. The global attack handler calls `npc_default_attack`, which reads `attack_anim`.
3. Under **Animations**, change **Attack** from `human_sword_slash` to `human_sword_stab`. Play the sequence or drag the frame slider. Switch between **Original** and **Draft** to compare the sword movements.
4. Under **Defense**, change **Slash defense** from 15 to 20. The comparison should list two changes. Leave **Damage style** at `^slash_style`. This changes the animation while retaining slash damage.
5. Choose **Review changes**. Check that only the two intended parameter values changed. Choose **Save file**, then [compile and play](building-and-playing.md). Attack a warrior in Al-Kharid and watch for the stabbing motion when it retaliates.

Before saving, open [Simulate](playtesting.md#compare-melee-fights) to compare the saved and draft monster against one player loadout. Trials use revision 289 basic melee.

### Read a combat definition

- **Base levels**, **Offense** and **Timing and behavior** show levels, bonuses, attack range in tiles and delays in ticks. One tick is 0.6 seconds. A default appears as a hint until you enter an override. Remove the override with **×**. If a key repeats, the last row takes effect. Removing it exposes the previous value.
- Type a sequence or sound symbol for suggestions. The preview plays available animation frames. Sound fields check synth references without playing audio. Constants such as `^slash_style` keep their spelling. Fix new errors before review. **Existing** warnings can remain while you change other values.
- A matching script can select a different attack or control the timing. For example, magic can use a spell's animation. Global handlers also appear for characters such as Zeke who have no player action in slot 2. Editing stats alone won't give Zeke an Attack action.
- The handler viewer is read-only. For custom behavior or boss phases, finish the NPC draft and [open the RuneScript file](scripts-and-spells.md#find-a-script). A duplicate can inherit category and global handlers. NPC-specific handlers stay with the original symbol.

## Design an item

In revision 289, open **Assets → Items**, select an item and choose **Edit definition**. **Editing shared item** affects every use of that item. To change just one stack on the map, [edit the ground item](objects-and-spawns.md#edit-one-spawn).

### Make a two-handed sword

1. In a practice project, search for `bronze_2h_sword`, open its definition and choose **Duplicate**. Enter `practice_2h_sword` as the **New symbol**. Keep the display name or give the copy its own name. The `cert_` prefix is reserved for certificates.
2. In **Equipment slots**, leave `wearpos` as `righthand` and `wearpos2` as `lefthand`. The first holds the weapon and the second prevents using a shield at the same time.
3. Under **Combat bonuses**, change `slashattack` from 9 to 12. The summary should show the new symbol and just that one field change. Use the menu above the preview to inspect the inventory and worn models. Drag to rotate.
4. Choose **Review changes**. Expect one appended section and one new ID in `pack/obj.pack`. **Cancel** returns to the draft. **Cancel copy** restores your shared draft, including edits made before duplication.
5. Choose **Save file**. After reload the new sword is ready to place. Click the map once, press **Esc** and save the map. [Compile and play](building-and-playing.md), pick up the sword and choose **Wield**. With free inventory space, a previously equipped shield returns to your inventory.

### Check an item before saving

- **Item details** accepts weights in `g`, `kg`, `oz` or `lb`. Include the suffix. The converted weight must fit −32768 to 32767 grams. Stackable weapons and ammunition can occupy equipment slots.
- **Inventory appearance**, **Worn models** and **Chat heads** use model symbols. The second box on each primary worn model holds its offset (−128 to 127). Changing the symbol preserves the offset. [Frame the inventory icon](art.md#frame-an-inventory-icon) in the live slot preview. Scroll down for the separate 3D model with draft recolors. Check body fit and offsets in Play.
- **Recolors** pairs a source color with its replacement. Add or remove pairs at the end. **Combat bonuses** and **Other parameters** keep repeated rows separate. Use **Source** to rename a parameter or edit unrecognized syntax. During duplication, Source shows only the copy's body.
- **Inventory actions** and **Ground actions** change menu labels. Scripts for the original symbol stay with it. A copy can still use shared category or global behavior. [Edit RuneScript](scripts-and-spells.md) for custom actions.
- Fix new errors before review. Warnings marked **Existing** let you preserve unrelated source problems. Compile after saving to check the complete project. Other revisions use the general fields editor.

## Edit shop stock

Use a practice copy of revision 289 Content. Changes to a shared inventory affect every player trading at that shop in the same world.

1. In **Assets → Inventories**, search for `scimitarshop` and choose **Edit definition**. The **Shop** tab opens with four products in a 40-slot grid.
2. Select slot 1. The bronze scimitar has a base cost of 32 gp. Enter 1 in **Simulated stock** to see the price you pay rise to 34 gp. This preview leaves the file unchanged.
3. Set **Count** to 2 and **Rate (ticks)** to 5. Keep **Scope** set to **Shared** and leave **Restock** and **Stack all** on.
4. Select empty slot 5 and enter `black_scimitar` in **Item symbol**. Leave **Count** at 1 and set the rate to 10.
5. Choose **Review changes**. Check for `stock1=bronze_scimitar,2,5` and `stock5=black_scimitar,1,10`. The neighboring inventories should be unchanged.
6. Choose **Save file**, then [compile and play](building-and-playing.md). Bring coins to Zeke in Al-Kharid. Choose **Trade** and buy both bronze scimitars. One should return within three seconds and the next about three seconds later if nobody else trades.

### Arrange products

Enter a destination slot and choose **Move** for a gap or **Swap** for an occupied slot. **Clear slot** leaves a gap and keeps later numbers intact. A count of zero keeps the product listed. Move or clear stock before reducing capacity. The standard shop window shows 40 slots. The file can configure stock only in slots 1–255 and within the inventory's capacity.

**Fields** and **Source** share the same draft. Use them to correct malformed rows or duplicate slot numbers. The Shop tab is also available on other stocked inventories such as skill guides. Those inventories can repeat products and leave gaps.

### Read the estimates

- One world tick normally lasts 0.6 seconds. With shared restocking, stock moves one unit toward the configured count on ticks divisible by the rate. The next tick can arrive immediately after a purchase. A blank rate and a zero rate both disable this adjustment.
- **Stack all** keeps non-stackable products together in a shop slot. **Accept all stock** lets the standard shop scripts buy eligible unlisted items. With restocking enabled, a general store also removes one unit of unlisted or zero-target stock every 100 ticks.
- The base cost comes from the item. Buy and sell estimates use the selected **Pricing source**, the simulated quantity and standard shop rules. Scripts may restrict trades or calculate a different price. Repeated products and unresolved prices have no estimate.
- Open an item, shopkeeper or script link to inspect its source. Choose **Back to shop** to keep editing. Links cover explicit owners and direct shop calls, including calls in a local procedure or label used by an NPC. Longer call chains and custom scripts can require [manual inspection](scripts-and-spells.md#find-a-script).

## Edit a gem recipe

Use a practice copy of revision 289 Content. A recipe sets the Crafting level, XP, items and animation for one kind of gem.

1. Under **Assets → Recipes**, search for `diamond_cutting`, select it and choose **Edit definition**. The same recipes are available under **Rows**.
2. In **Recipe**, check the uncut diamond and diamond previews. Play the cutting animation or drag the frame slider. The preview uses a human model. Check held items in Play.
3. Change **Crafting level** from 43 to 45. Set **Experience (tenths of XP)** to 1125. A successful cut should now give 112.5 XP at the standard rate.
4. Drag **Preview level** to 44. The player keeps the uncut gem and earns no XP. Move it to 45 to see the success message. Moving this slider never edits the file.
5. Choose **Review changes**. Expect only `data=level,45` and `data=experience,1125` to change under `[diamond_cutting]`. Choose **Save file**, then [compile and play](building-and-playing.md). At level 45, use a chisel on an uncut diamond to receive a diamond.

### Check the chance of smashing a gem

Open `red_topaz_cutting`. At level 16, 122 of the 256 possible rolls succeed. A success earns 25 XP. A failed cut consumes the gem and gives one crushed gemstone and 6.3 XP. The client shows whole XP totals, so the fractional part can carry over to a later action.

- **Success rates (low,high)** takes two whole numbers separated by a comma. They control the roll at levels 1 and 99. Higher values can guarantee success before level 99. Use **×** to remove an override. Without a rate pair or a table default, a qualifying player always succeeds.
- **Below-level name** and **Product name** change the wording in the level check and cutting messages. Omitted names come from the output item. These controls and success rates appear only for compatible table columns.
- **Recipe**, **Fields** and **Source** share one draft. Edit just the selected row. Each input must be unique across the gem table. Use the suggested packed items and sequences, and fix new errors before review.
- The preview follows the standard crafting script at 1× XP. Membership restrictions, custom scripts and server multipliers can affect actual results. Adding a new input to the table alone won't make it usable with a chisel. Check the cases in [RuneScript](scripts-and-spells.md#find-a-script) in `uncut_gem.rs2`. Other recipe formats use the general source editor.

## Balance Woodcutting progression

Use the **Progression** worksheet in revision 289 to compare how many successful chops it takes to reach a level. Use a practice copy of Content for the example.

1. Under **Assets → Woodcutting**, search for `normal_tree_table` or a scenery symbol such as `lighttree2`. Select the result and choose **Edit definition**. You can also open the same definition under **Rows**.
2. Leave **Starting XP** at 0 and **Target level** at 2. Level 2 takes 83 XP. At 25 XP per chop, normal trees need four successful chops. Enter 120 in **Successful chops/hour** to see a two-minute estimate.
3. Expand **28 scenery symbols** to check which trees share the reward. In the original Content, changing this one row affects all 28. Change **Reward (tenths of XP)** from 250 to 325. The worksheet now shows 32.5 XP per chop, three successful chops and 1m 30s.
4. Choose the line number under **Source** to check the edited row. Return to **Progression** and choose **Review changes**. Only `data=productexp,250` should change to `data=productexp,325` under `[normal_tree_table]`.
5. Choose **Save file**, then [compile and play](building-and-playing.md). Take an axe and leave inventory space for logs. At the standard XP rate, two successful normal chops should give two logs and 65 Woodcutting XP. The client displays whole XP totals.

### Read the comparison

- **Starting XP** accepts up to one decimal place, from 0 to 200 million. Choose a target from level 1 to 99. The worksheet finds the starting level and rounds the remaining chops up. If you already reached the target, it shows zero chops.
- Each row assumes you use that tree for the whole interval. **Locked** means your starting level is too low. **No XP** means the reward is zero. **Unknown** means the worksheet cannot determine the value. Select another row by clicking its symbol.
- Enter a measured rate of successful, XP-awarding chops per hour. The same rate applies to every tree. Leave it blank to compare counts alone. The worksheet assumes 1× XP, unboosted levels and access to the tree. Membership, quest access, equipment, custom scripts and special rewards such as maple donations on Miscellania can change actual results.
- Changing the starting XP, target or rate only updates the preview. **Required level** and **Reward** edit Content. Level 0 allows a level 1 player to start. Jungle trees use a quest script that ignores this field, so their level control is disabled.
- Only existing, unique decimal literals are editable. Save or **Reset edits** before switching trees. During a worksheet edit, **Source** is a read-only preview. With no pending worksheet edit, use **Fields** or **Source** for general editing. Finish those edits before returning to **Progression**.
