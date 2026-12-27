# Review, save or discard changes

Map edits stay in memory until you save. Saving writes directly to your open Content folder. Check the folder name at the top and keep a backup of anything important.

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

[Gameplay designs](gameplay.md#pick-tiles-and-review-files) use a separate review for linked files. **Keep draft** retains the design for this project until you exit or switch projects or revisions.

If the review appeared while creating a square, opening an existing source file, switching projects or revisions, reloading, building or starting Play, choose what to do with the draft and then repeat your original action.

For a [generated island](islands.md), **Save all changes** includes the map label and any NPC, script and Port Sarim changes in the review. Saving this batch reloads the project. Undo the draft before saving if you want to remove the island.

## Undo a mistake

Use **Ctrl+Z** for a map edit and **Ctrl+Shift+Z** to redo it. If the edit has already been saved and is still in the undo history, undo it and **save again** to update the file. History covers the last 100 edits across squares. Undo and redo restore the selection and jump to the affected square. An ordinary map save keeps history. Reloading the project clears it. Use your backup to restore earlier files.

## If the file changed elsewhere

LostEngine blocks a save when the file on disk differs from the version you opened. Keep a separate copy of any text or notes you want to reuse before discarding the draft. Choose **File → Reload project**, inspect the latest version and reapply only the changes still needed. [Troubleshooting](troubleshooting.md) covers other save errors.
