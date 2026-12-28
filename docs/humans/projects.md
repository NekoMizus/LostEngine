# Start a project and work with others

## Copy an existing world

Use **New project** on the welcome screen or **File → New project**. The template is a local [LostCity Content folder](installation.md#if-you-need-content). Save or discard pending map edits first. Changing projects also closes HUD and gameplay drafts.

1. Click **Choose template** and select the folder containing `maps`, `scripts`, `models`, `textures` and `pack`. Check the detected revision, map count, estimated template size and local integration status.
2. Select **Copy landscape** to keep the world. Enter an unused folder name such as `Practice` and click **Choose parent**. Pick a folder outside the template. Check the full destination path.
3. Click **Create project**. LostEngine copies supported source files, assets and license notices into a temporary sibling folder. It opens and packs the maps there to check them. The new folder appears and opens when validation succeeds.
4. Hover over the project name to check your path. [Edit and save a tile](getting-started.md) in the copy. The original stays unchanged.

Choose **Cancel creation** to stop a copy. If creation fails, the previous project stays open. Choose another name for an occupied destination, including an empty folder. Linked source entries and linked folder paths are unsupported.

The copy omits Git history, local settings, build output and credential files. Only recognized Content formats and notices are copied. Keep any custom tools and unrelated files separately. If you need the original branch and history, use [Open Content folder](installation.md#make-a-practice-copy) on a working checkout.

## Start an empty landscape

Use a revision 289 template. The new world retains scripts, assets, definitions and their IDs. It replaces the old landscape, placements, area tables, map labels and map registrations. The generated squares are free-to-play. They start with no multi-combat or hidden world map areas.

1. In **New project**, select **Empty landscape · 289**. Set **Center square X** and **Center square Z** to `50`. Choose **3 × 3** and **Ocean**.
2. Leave the starting tile at world coordinates `3232, 3232` on plane 0. Check the north-up preview. The orange marker sits in a 7 × 7 grass clearing. Ocean blocks movement. **Grass** makes the surroundings walkable.
3. Click **Create project**. The editor focuses on **Landscape start**. Expect nine maps with empty scenery, NPC and ground item layers. **Build → Pack all maps** produces 36 streams. A **1 × 1** world produces four.
4. Open **Map only · Check Play** in the status bar if it appears. Read the missing square names and script locations. Map editing and packing remain available.

Keep the entire clearing inside the preview. The start controls the editor camera. The Engine chooses where new players log in, and retained scripts can send a player elsewhere on login or death. LostEngine checks those locations and looks for literal references to missing squares, including references in optional scripts. It cannot simulate every script path. Migrate the destinations or add the necessary maps, then **File → Reload project** to check again. Play also needs the [local 289 integration](building-and-playing.md).

## Transfer a map square

Use **File → Transfer map square** to replace one existing square in the open project. The source is a separate, read-only Content folder. Both projects need a [supported JM2 revision](compatibility.md). The editor matches assets using the names in each project’s ID tables, so a tree can have different numbers in the two worlds.

1. For example, rotate the tree at `3225, 3232` in a 289 practice copy and save it. Open a separate 291 destination and finish any pending edits.
2. Choose **File → Transfer map square → Choose source**. Pick the 289 Content folder. Check the paths and revisions. Select `m50_50` on both sides. A different destination keeps the same positions within its square.
3. Click **Match symbols**. Check the usage counts. For each missing, ambiguous or out-of-range symbol, select a row and search the destination by symbol or ID. Choose a replacement for every use of that row. Underlays and overlays have separate limits. Clear **Conflicts only** to inspect automatic matches.
4. Click **Pack & review**. Expect four streams from a temporary build. Check the replacement names and the differences, or compare both complete files for large changes. Identical squares need no save.
5. Choose **Replace m50_50**. Look for the rotated tree in the destination. To undo the saved transfer, use [Save history](saving.md#restore-a-saved-batch).

The replacement includes all four planes, terrain, scenery and spawn stacks. Scripts, definitions, labels, ID tables and neighboring squares stay unchanged. Check seams, collision and gameplay separately. If either square or an ID table changes, reload the project and compare again.

## Compare saved changes in Git

Open **File → Git Changes** with a Content folder inside a Git checkout. The panel shows changes within that folder, even if the repository contains other projects. Use **Refresh** after an outside edit. Opening the panel after a save reads the updated files.

| Section | What you are comparing |
| --- | --- |
| **Review unsaved editor changes** | Your map draft and its linked edits before saving |
| **Staged** | The last commit and the Git index |
| **Unstaged** | The index and the saved files on disk |
| **Untracked** | New files outside the index |
| **Recent commits** | Up to 20 commits affecting this folder |

For example, stage a map in your Git tool, then change it again in LostEngine and save. Select it under **Staged** and **Unstaged** to see the two different diffs. A binary file gets a summary. **Open file** takes you to a known map or source after you resolve any pending map draft.

The panel is read-only. Stage, commit, switch branches and push in your Git tool. A new repository has no commits yet. **Detached HEAD** means you have a commit checked out without a current branch. You can keep editing even when Git is missing or the project has no repository.

## Merge a shared square

When another editor saves in the same folder, click **Changes on disk** in the status bar or open **File → Shared edits**. With no unsaved map edits, **Reload project** updates your view and clears undo history. File notifications can be delayed or unavailable. Saving always checks the affected files again.

1. Try editing different tiles of the same square in two editors. Save in the first editor. In the second, open **Shared edits** or choose **Review merge** from the map review.
2. Expand **Incoming map changes** to see the first editor’s changes. Independent edits combine automatically. **Result compared with disk** shows what the second save will add to the first.
3. If you both changed the same terrain tile or the same placement stack, compare **Base** with the local and incoming rows. Choose **Use local** or **Use incoming** for each conflict. A choice covers the entire ordered stack of scenery, NPCs or items on that tile and plane. Duplicate rows may need a decision even when other changes look independent.
4. Check the resulting diff. **Save merged changes** backs up the affected files, saves and reloads. **Accept disk version** drops local changes when the result matches disk. **Cancel** preserves the original draft.

If files change again, **Restart review** reads fresh versions and clears previous choices. Missing files, changed linked scripts and conflicting ID registrations can block the merge. Coordinate with the other editor, keep a copy of your diff and [resolve the source changes](saving.md#if-the-file-changed-elsewhere) before retrying. LostEngine provides no network synchronization or live cursors.

## Install an inspector

A local JSON file can group existing NPC or item fields. The layout reads and edits the same definition as **Fields** and **Source**.

1. With revision 289 open, choose **File → Extensions → Install extension**. Select `examples/extensions/npc-stats.json` from the LostEngine repository.
2. Search NPCs for `al_kharid_warrior`, choose **Edit definition**, then select **NPC stats** beside **Fields**. Change `hitpoints` from `19` to `24` in a practice copy.
3. Switch to **Source** and back. The draft stays in place. **Review changes** should show one replaced line. Save it or discard the draft.
4. Use **File → Extensions** to disable, enable or remove the installed copy. Removing a layout leaves definitions untouched.

Missing fields are listed without adding rows. Repeated fields appear in source order. Each layout must support the project's revision and use a unique ID. Invalid layouts are skipped and the built-in editors remain available. See the [inspector manifest](../ai/extensions.md) to write your own.
