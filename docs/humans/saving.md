# Review, save or discard changes

Saving writes directly to your open Content folder. Check the folder name at the top. LostEngine keeps draft checkpoints and save history in your local editor data. Keep a separate backup or Git history for anything important.

## Edit two squares together

1. In a practice copy, edit a tile in `m50_50`. Use **Map browser** to jump to `m51_50` and edit a tile there. Use two separate strokes for this example. A [single stroke across the boundary](terrain-and-brushes.md#try-a-four-square-junction) changes both squares in one undo step.
2. Under **Unsaved squares**, click `m50_50`. Both edits remain. Press **Ctrl+Z** to return to `m51_50` and undo the second edit. Press **Ctrl+Shift+Z** to restore it.
3. Press **Ctrl+S**. Expect a separate diff for each map, even if you are looking at a different square. **Save all changes** writes both maps together. There is no individual save or discard within a batch.

## Read the review

1. On the map, click **Review & save** or press **Ctrl+S**. In the source editor, use **Review changes**.
2. Check the filename above each diff. A line beginning with `-` will be removed. A line beginning with `+` will be added. Other lines show where the change fits.
3. If you duplicated a definition, also check the new ID and name that will be added to the listed `.pack` file.

![Review with a minus sign on the original line and a plus sign on the replacement](../_static/images/review.png)

| Button | Result |
| --- | --- |
| **Cancel** | Return to editing and keep your draft. |
| **Discard changes** | Drop the draft. For maps, restore all edited squares to the last saved text, drop linked changes and clear undo and redo history. |
| **Save file** | Write the change. A successful map save shows **Saved**. Saving a definition or script reloads the project. |
| **Save asset** | Save the [art or audio](art.md) file and its reviewed registrations together, then reload. A texture or sprite edit replaces the shared PNG. |
| **Save all changes** | Write all reviewed files together. If a file changed on disk, the review stays open and your edits remain in memory. |

[New script](scripts-and-spells.md#create-a-runescript-file) includes pending map edits and linked files in the same review. **Discard all changes** drops the entire batch. To abandon only the new file, choose **Cancel**, then **Close** in the editor and confirm. A successful script save reloads the project and clears undo history.

**Tab** and **Shift+Tab** cycle through the controls in the open dialog. For example, you can review an unsaved script with the keyboard and choose **Cancel** to return to the same text.

[Gameplay designs](gameplay.md#pick-tiles-and-review-files) use a separate review for linked files. **Keep draft** retains the design for this project until you exit or switch projects or revisions.

If the review appeared while creating a square, opening an existing source file, switching projects or revisions, reloading, building or starting Play, choose what to do with the draft and then repeat your original action.

For a [generated island](islands.md), **Save all changes** includes the map label and any NPC, script and Port Sarim changes in the review. Saving this batch reloads the project. You can [restore the whole batch](#restore-a-saved-batch) later.

## Undo a mistake

Use **Ctrl+Z** for a map edit and **Ctrl+Shift+Z** to redo it. If the edit has already been saved and is still in the undo history, undo it and **save again** to update the file. History covers the last 100 edits across squares. Undo and redo restore the selection and jump to the affected square. An ordinary map save keeps history. Reloading the project clears it.

## Resume a map draft

1. In a practice copy, make two map edits. Press **Ctrl+Z** once. Close the editor and choose **Keep map draft**. This writes a checkpoint immediately.
2. Reopen the same folder and revision. In **Recover map draft**, choose **Inspect** to see what would return. Choose **Resume** to restore your selection and edits without writing to Content.
3. Press **Ctrl+Shift+Z** to redo the second edit. **Ctrl+S** opens the normal review. Saving or discarding clears the checkpoint.

If you undo all the way back to **Saved**, you can close without a prompt. LostEngine immediately queues a checkpoint with your remaining redo steps. Reopen the project and choose **Resume** to redo them.

LostEngine also checkpoints completed gestures after a short pause. A crash can lose the most recent gesture. Large drafts keep their current text first and may lose some history. Recovery includes changes linked to the map, such as an island ferry. Separate source, artwork, HUD and gameplay drafts, sign-in details and playtest state are excluded.

If a file changed, **Inspect** compares the recovered edits with the baseline and shows changes on disk separately. **Resume** stays disabled. Copy any text you need from the diff, or restore the expected files and choose **Reload**. **Open another folder** leaves the checkpoint in place. **Discard** asks for confirmation and removes it, including any remaining undo and redo.

## Restore a saved batch

1. Save a map edit or an entire island and reopen the project. Choose **File → Save history**. Select the save by time and affected path.
2. Check the proposed changes. A restore can remove files added in the original save. Binary assets and large text files show byte counts. For batches over 20 files, search by path and choose **Show changes** to inspect a text file. Filtering the list keeps the entire batch selected for restore. For an island, verify the list includes the affected maps, label, scripts and ID registrations.
3. Choose **Restore batch**. The editor restores the original bytes and reloads the project. Reopen **Save history** to find a new entry marked **Restored**. Restoring that entry reverses the restore.

LostEngine keeps up to 20 successful batches for each folder and revision. When the history fills up, it removes the oldest entry that you’ve already reversed. This lets you work back through all 20 saves. If you haven’t reversed any entries, the oldest save drops out.

Restoring requires the files to match the saved result. If a later save touched the same files, restore that newer change first. LostEngine refuses to remove a newly created file that someone has since edited. Choose **Refresh** to check the files again after resolving a mismatch.

If you saved a new NPC and then saved its spawn separately, restoring the NPC first would leave a broken spawn. **Save history** shows the map, line, ID and tile and disables **Restore batch**. Restore the newer map save first, or remove or replace the spawn and save the map. The same check protects scenery and ground items. Placements removed by the same batch need no separate action.

If you later bring back the spawn, its original ID must still belong to the same symbol. Restore the matching definition first if needed. For backups made before this check was added, verify the symbol yourself if you have reused the ID.

If a backup cannot be recorded, saving stops before the first write. **Interrupted** and **Failed** batches are listed separately from successful saves and cannot be restored. Check those files on disk against your own backup.

## If the file changed elsewhere

LostEngine blocks a save when a file on disk differs from the version you opened. For a map, try [Review merge](projects.md#merge-a-shared-square). For overlapping script changes or ID assignments, keep a copy of any text you want to reuse before discarding the draft. Choose **File → Reload project**, inspect the latest version and reapply only the changes still needed. [Troubleshooting](troubleshooting.md) covers other save errors.
