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
