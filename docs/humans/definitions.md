# Edit or duplicate a definition

A **definition** is a shared description of something in the game. For example, a tree can have a name, a description and a 3D model. Editing that definition can change every tree that uses it. To change just one tree's position, [move its placement](map-editing.md).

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
